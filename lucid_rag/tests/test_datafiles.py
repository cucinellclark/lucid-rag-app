"""find_data_files and its index, with Globus faked (no network)."""

from __future__ import annotations

import asyncio
import json
from typing import TYPE_CHECKING, Any

import httpx
import pytest

from lucid_rag.app import chat_tools, datafiles
from lucid_rag.app.chat_tools import DataFilesResult, ToolError

if TYPE_CHECKING:
    from collections.abc import Iterator

EXP4 = "RPE1_Experiment4_Knockout_CDKN1A"
STAR = "_Aligned.sortedByCoord.out.bam"
PLATE = "RPE1_Experiment2/cell_painting/extracted/Week3/Control_1-Measurement 1"
PATHS = [
    "RPE1_Experiment1/rnaseq/RPE1_Experiment1_counts.txt",
    "RPE1_Experiment1/rnaseq/RPE1_Experiment1_tpms.txt",
    "RPE1_Experiment1/rnaseq/RPE1_Experiment1_diffexp.txt",
    *(
        f"RPE1_Experiment1/rnaseq/bam_files/{d}_W{w}_R{r}{STAR}{x}"
        for d in ("d0", "dA", "dE")
        for w in range(1, 10)
        for r in (1, 2)
        for x in ("", ".bai")
    ),
    "RPE1_Experiment1/variation/bam_files/RPE1_DNA_dE_W9_R2.bam",
    "RPE1_Experiment3/variation/Rufus/0_dot_001_wk10_L_m7_all_control_rufus.tar.gz",
    "RPE1_Experiment3/variation/Rufus/2_wk5_L_m7_all_control_rufus.tar.gz",
    f"{EXP4}/rnaseq/bam_files/RPE1_KO_RNA_dF_week_5_R1{STAR}",
    f"{EXP4}/rnaseq/bam_files/RPE1_WT_RNA_dF_week_5_R1{STAR}",
    f"{EXP4}/single_cell_rnaseq/parse_output/sample_bams_sublibrary1/KO_A_W9.bam",
    f"{EXP4}/single_cell_rnaseq/seu_filtered.h5ad",
    f"{EXP4}/sequencing_data/Forrester_8_parse_scRNA_1_202681.tar",
    "RPE1_Recovery_Experiment1/rnaseq/RPE1_Recovery1_diffexp.txt",
    "RPE1_Recovery_Experiment1/sequencing_data/fastq_RNA_dE_samples.zip",
    "HUVEC_Experiment1/rnaseq/bam_files/HUVEC_RNAdB_W3_R2" + STAR,
    "ANL_Week1_3DosePlates/analysis/manifest_P1_h2ax.csv",
    f"{PLATE}/subset.json",
]
CATALOG = {
    "index_crawled_at": "2026-12-01T20:52:24Z",
    "plates": [
        {
            "path": PLATE,
            "experiment": "RPE1_Experiment2",
            "plate_id": "x",
            "measured_at": "2025-05-28T10:00:00-04:00",
            "label": {"week": 3, "text": "Week 3 · Control plate · #2"},
        }
    ],
}
BIG = 6_000_000_000


class FakeGlobus:
    def __init__(self) -> None:
        self.up = True
        self.calls = 0
        self.gone: set[str] = set()

    def handle(self, req: httpx.Request) -> httpx.Response:
        if req.method == "HEAD":
            return httpx.Response(404 if req.url.path[1:] in self.gone else 200)
        self.calls += 1
        if not self.up:
            return httpx.Response(503)
        if req.url.path.endswith("catalog.json"):
            return httpx.Response(200, json=CATALOG)
        rows = [{"p": "RPE1_Experiment1", "t": "d", "s": 1}] + [
            {"p": p, "t": "f", "s": BIG if p.endswith(".zip") else 1500} for p in PATHS
        ]
        return httpx.Response(200, text="\n".join(json.dumps(r) for r in rows))


@pytest.fixture(autouse=True)
def globus(monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeGlobus]:
    fake = FakeGlobus()
    monkeypatch.setattr(
        datafiles,
        "_client",
        lambda: httpx.AsyncClient(transport=httpx.MockTransport(fake.handle)),
    )
    datafiles.reset()
    yield fake
    datafiles.reset()


def find(**kw: Any) -> DataFilesResult | ToolError:
    return asyncio.run(chat_tools.find_data_files(**kw))


def names(**kw: Any) -> list[str]:
    res = find(**kw)
    assert isinstance(res, DataFilesResult), res
    return [f.name for f in res.files]


@pytest.mark.parametrize(
    "who", ["rpe1-exp1", "rpe1_exp1", "RPE1 Experiment 1", "RPE1_Experiment1"]
)
def test_counts_table_by_any_experiment_name(who: str) -> None:
    assert names(experiment=who, file_type="counts") == ["RPE1_Experiment1_counts.txt"]


def test_bams_by_dose_and_week() -> None:
    got = names(
        experiment="rpe1-exp1", file_type="bam", assay="rnaseq", dose="de", week=9
    )
    assert got == [f"dE_W9_R{r}{STAR}{x}" for r in (1, 2) for x in ("", ".bai")]


@pytest.mark.parametrize(
    ("name", "dose", "week"),
    [
        (f"a/rnaseq/b/HUVEC_RNAdB_W3_R2{STAR}", "dB", 3),
        (f"a/rnaseq/b/RPE1_KO_RNA_dF_week_5_R1{STAR}", "dF", 5),
        ("a/variation/Rufus/0_dot_001_wk10_L_m7.tar.gz", "dA", 10),
        ("a/variation/Rufus/0_dot_01_wk1_L_m7.tar.gz", "dB", 1),
        ("a/variation/Rufus/0_dot_1_wk1_L_m7.tar.gz", "dC", 1),
        ("a/variation/Rufus/2_wk5_L_m7.tar.gz", "dE", 5),
        (f"a/rnaseq/b/Day_0{STAR}", "d0", 0),
        ("a/sequencing_data/fastq_d0_hrad_samples.zip", "d0", None),
        ("a/single_cell_rnaseq/x/KO_A_W9.bam", "A", 9),
        (f"a/rnaseq/b/control_wk2{STAR}", "d0", 2),
        (f"a/rnaseq/b/1_wk9{STAR}.bai", "dD", 9),
        ("a/variation/b/KO_DNA_dJ_week_5.bam", "dJ", 5),
        (f"RPE1_Recovery_Experiment1/rnaseq/b/dH_S1_R1{STAR}", "dH", 1),
    ],
)
def test_dose_and_week_from_names(name: str, dose: str, week: int | None) -> None:
    f = datafiles.parse_file(name, 1)
    assert (f.dose, f.week) == (dose, week)


def test_types_from_names() -> None:
    for name, want in (
        ("HUVEC_DNA_dB_W1_filtered.vcf.gz.tbi", "variants"),
        ("HUVEC_DNA_dB_W1_filtered.vcf.gz", "variants"),
        ("rpe1_exp2_bam_files.tar", "bam"),
    ):
        assert datafiles.parse_file(f"a/variation/b/{name}", 1).type == want


def test_moved_files_are_left_out(globus: FakeGlobus) -> None:
    table = "RPE1_Experiment1/rnaseq/RPE1_Experiment1_{}.txt"
    globus.gone = {table.format("counts")}
    res = find(experiment="rpe1-exp1", assay="rnaseq")
    assert isinstance(res, DataFilesResult) and res.view
    assert res.total == 110
    assert all(i.path not in globus.gone for i in res.view.items)
    assert res.note and "2026-12-01" in res.note
    none = find(experiment="rpe1-exp1", file_type="counts")
    assert isinstance(none, DataFilesResult)
    assert (none.total, none.view, none.available) == (0, None, None)
    assert none.note and "moved or removed" in none.note


def test_genotype_filter() -> None:
    got = names(experiment="rpe1-exp4-cdkn1a", assay="rnaseq", genotype="KO")
    assert got == [f"RPE1_KO_RNA_dF_week_5_R1{STAR}"]


def test_single_cell_dose_is_not_a_dose_rate_code() -> None:
    res = find(assay="single_cell", file_type="bam", dose="A")
    assert isinstance(res, DataFilesResult)
    assert [f.name for f in res.files] == ["KO_A_W9.bam"]
    assert res.note and "not the codes" in res.note
    assert "KO_A_W9.bam" not in names(file_type="bam", dose="dA")


def test_table_for_one_dose_returns_whole_table_with_note() -> None:
    res = find(experiment="rpe1-exp1", file_type="counts", dose="dE", week=9)
    assert isinstance(res, DataFilesResult)
    assert res.total == 1
    assert res.note and "several samples" in res.note


def test_absent_sample_is_not_replaced_by_another() -> None:
    res = find(experiment="rpe1-exp1", file_type="bam", dose="dJ")
    assert isinstance(res, DataFilesResult)
    assert (res.total, res.files, res.view) == (0, [], None)


def test_missing_type_lists_what_exists() -> None:
    res = find(experiment="rpe1-exp4-cdkn1a", file_type="counts")
    assert isinstance(res, DataFilesResult)
    assert res.total == 0 and res.available
    assert res.available["rnaseq bam"] == 2
    assert res.available["single_cell matrix"] == 1


def test_plates_have_titles_and_hide_their_parts() -> None:
    res = find(experiment="rpe1-exp2", week=3)
    assert isinstance(res, DataFilesResult)
    assert [(f.name, f.measured) for f in res.files] == [
        ("Week 3 · Control plate", "2025-05-28")
    ]
    assert res.view
    assert res.view.items[0].path == PLATE


def test_caps_and_folder() -> None:
    res = find(experiment="rpe1-exp1", assay="rnaseq", file_type="bam")
    assert isinstance(res, DataFilesResult)
    assert res.view
    assert (res.total, len(res.files), len(res.view.items)) == (108, 15, 50)
    assert res.not_listed == 93
    assert (res.doses, res.weeks) == (["d0", "dA", "dE"], list(range(1, 10)))
    assert res.view
    assert res.view.folder == "RPE1_Experiment1/rnaseq/bam_files"
    assert res.view.indexed_at == "2026-12-01"
    assert chat_tools._size(res.model_copy(update={"view": None})) < 8000


def test_model_never_sees_paths_or_urls() -> None:
    res = find(experiment="rpe1-exp1")
    assert isinstance(res, DataFilesResult)
    seen = res.model_dump_json(exclude={"view"})
    assert "http" not in seen and "/" not in seen
    assert res.available and res.available["rnaseq counts"] == 1


def test_caveats() -> None:
    res = find(experiment="rpe1-recovery")
    assert isinstance(res, DataFilesResult)
    assert res.note and "provisional" in res.note and "Globus transfer" in res.note


def test_bad_arguments() -> None:
    assert isinstance(find(), ToolError)
    res = find(experiment="rpe1-exp9")
    assert isinstance(res, ToolError) and "rpe1-exp1" in res.suggestions


def test_every_slug_is_mapped() -> None:
    data = chat_tools._experiments_data()
    if data is None:
        pytest.skip("experiments.json not built")
    assert {e["slug"] for e in data["experiments"]} == set(datafiles.SLUG_FOLDERS)


def test_index_is_cached_and_survives_an_outage(
    globus: FakeGlobus, monkeypatch: pytest.MonkeyPatch
) -> None:
    names(experiment="rpe1-exp1")
    names(experiment="rpe1-exp1")
    assert globus.calls == 2  # the two index files, once
    globus.up = False
    monkeypatch.setattr(datafiles, "_next_fetch", 0.0)
    assert names(experiment="rpe1-exp1", file_type="counts")


def test_index_down_from_the_start(globus: FakeGlobus) -> None:
    globus.up = False
    res = find(experiment="rpe1-exp1")
    assert isinstance(res, ToolError) and "unavailable" in res.error
