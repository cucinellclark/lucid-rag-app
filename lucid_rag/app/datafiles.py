"""The LUCID Globus collection's file index, for the chat's find_data_files tool.

The collection cannot list folders over HTTPS, so a crawler on Polaris writes an
index into it under `_lucid_index/` (the /files pages read the same one; see
frontend/src/lib/globus.ts and catalog.ts):
- `_search.jsonl`: one {p, t, s} (path, d|f|i, bytes) per folder, file and image set;
- `catalog.json`: experiments and Cell Painting plates.

Both are fetched on first use and kept for an hour. If a refresh fails, the old
copy stays in use. The index is rebuilt by hand, so it can list files that have
since moved: `drop_missing` checks links before they are shown.

Assay, file type, dose, week and genotype are read from folder and file names,
which follow a different convention in each experiment.

The catalog's own dose text is deliberately not used: it gives mGy where the
site gives mGy/h.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

import httpx

from lucid_rag.app.config import get_settings

logger = logging.getLogger(__name__)

INDEX_TTL_S = 3600.0
# After a failed refresh, wait this long before trying again.
RETRY_S = 60.0
FETCH_TIMEOUT_S = 12.0
# Checking links: all together, at most this long, this many at once.
CHECK_TIMEOUT_S = 6.0
CHECK_PARALLEL = 10

# Site experiment slug -> collection folders. Kept by hand: the names differ.
# Cross-experiment analyses point at the experiments they draw on.
SLUG_FOLDERS: dict[str, tuple[str, ...]] = {
    "rpe1-exp1": ("RPE1_Experiment1",),
    "rpe1-exp2": ("RPE1_Experiment2",),
    "rpe1-exp3": ("RPE1_Experiment3",),
    "rpe1-exp4-cdkn1a": ("RPE1_Experiment4_Knockout_CDKN1A",),
    "rpe1-recovery": ("RPE1_Recovery_Experiment1",),
    "huvec-exp1": ("HUVEC_Experiment1",),
    "fibroblast-exp1": ("Fibroblast_Experiment1",),
    "fibroblast-exp2": ("Fibroblast_Experiment2",),
    "cellpainting-dose-plates-2026-09": ("ANL_Week1_3DosePlates",),
    "recovery-vs-irradiation": (
        "RPE1_Recovery_Experiment1",
        "RPE1_Experiment1",
        "RPE1_Experiment2",
    ),
    "cross-experiment-dose-response": (
        "RPE1_Experiment1",
        "RPE1_Experiment2",
        "RPE1_Experiment3",
    ),
    "claim-ddr-breakpoint": ("RPE1_Experiment1", "RPE1_Experiment2"),
    "claim-piecewise-vs-lnt": ("RPE1_Experiment1", "RPE1_Experiment2"),
}
# Expression dataset ids and other names the model may use.
ALIASES: dict[str, str] = {
    "rpe1_exp4": "rpe1-exp4-cdkn1a",
    "rpe1_exp4_ko": "rpe1-exp4-cdkn1a",
    "rpe1_exp4_wt": "rpe1-exp4-cdkn1a",
    "rpe1_ko_vs_wt": "rpe1-exp4-cdkn1a",
    "rpe1_experiment4": "rpe1-exp4-cdkn1a",
    "rpe1_recovery1": "rpe1-recovery",
}
# Folders outside the per-assay layout that hold only imaging data.
IMAGING_FOLDERS = {
    "ANL_Week1_3DosePlates",
    "Cell_Painting_Calibration",
    "N20_Super_Res_H2AX",
    "RPE1_Experiment2_H2AX",
    "gH2AX_RPE1_Cytation_Pilot",
}

ASSAY_OF_FOLDER = {
    "rnaseq": "rnaseq",
    "variation": "dna",
    "single_cell_rnaseq": "single_cell",
    "cell_painting": "cell_painting",
}
# Predicted dose rates (mGy/h) used as labels by RPE1 Experiment 3.
RATE_CODES = {"0.001": "dA", "0.01": "dB", "0.1": "dC", "1": "dD", "2": "dE"}

_DOSE = re.compile(r"(?<![A-Za-z])(?:RNA)?(d[0A-J])(?![A-Za-z0-9])")
_RATE = re.compile(r"^(0_dot_0*1|[12])_wk")
_WEEK = re.compile(r"(?<![A-Za-z])(?:W|wk|week_)(\d+)(?!\d)")
# Recovery samples are named by session, S1-S8, which the site's charts and
# tables hold in their "week" field.
_SESSION = re.compile(r"_S([1-8])_")
_GENOTYPE = re.compile(r"(?:^|_)(KO|WT)_")
_SC_SAMPLE = re.compile(r"^(?:KO|WT)_([0A-E])_W\d+\.")


class IndexUnavailableError(Exception):
    """The index could not be fetched and no earlier copy is held."""


@dataclass(frozen=True)
class DataFile:
    path: str
    size: int
    folder: str  # the top-level (experiment) folder
    type: str
    assay: str | None
    dose: str | None = None
    week: int | None = None
    genotype: str | None = None
    title: str | None = None  # plates only
    measured_at: str | None = None  # plates only

    @property
    def name(self) -> str:
        return self.title or self.path.rsplit("/", 1)[-1]


@dataclass(frozen=True)
class FileIndex:
    files: list[DataFile]
    folders: list[str]
    crawled_at: str | None


def _type_of(parts: list[str]) -> str:
    name = parts[-1].lower()
    area = parts[1] if len(parts) > 2 else ""
    if name.endswith((".bam", ".bai")) or "bam_files" in name:
        return "bam"
    if area == "sequencing_data" and name.endswith((".tar", ".bz2", ".zip", ".gz")):
        return "raw"
    if area == "cell_painting" and "raw_data" in parts:
        return "raw"
    if area == "rnaseq":
        for suffix, kind in (
            ("_counts.txt", "counts"),
            ("_tpms.txt", "tpm"),
            ("_diffexp.txt", "diffexp"),
        ):
            if name.endswith(suffix):
                return kind
    if name.endswith((".vcf", ".maf")) or (
        area == "variation" and name.endswith((".gz", ".tar", ".tbi"))
    ):
        return "variants"
    if name.endswith(".h5ad") or name.endswith("_filtered_matrices.zip"):
        return "matrix"
    if name.endswith((".png", ".tif", ".tiff")):
        return "image"
    return "other"


def _assay_of(parts: list[str]) -> str | None:
    if parts[0] in IMAGING_FOLDERS:
        return "cell_painting"
    area = parts[1] if len(parts) > 2 else ""
    if area == "sequencing_data":  # archives of every assay together
        if parts[0].startswith("RPE1_Recovery"):  # bulk RNA only
            return "rnaseq"
        name = parts[-1].lower()
        if "scrna" in name:
            return "single_cell"
        if "dna" in name:
            return "dna"
        return "rnaseq" if "rna" in name else None
    return ASSAY_OF_FOLDER.get(area)


def parse_file(path: str, size: int) -> DataFile:
    parts = path.split("/")
    name = parts[-1]
    assay = _assay_of(parts)
    dose: str | None = None
    week: int | None = None
    if assay == "single_cell":
        # Labelled 0, A-E: the single-cell data's own doses, not dA-dJ.
        if m := _SC_SAMPLE.match(name):
            dose = m[1]
    elif m := _DOSE.search(name):
        dose = m[1]
    elif m := _RATE.match(name):
        dose = RATE_CODES.get(m[1].replace("_dot_", "."))
    elif name.startswith("control_"):
        dose = "d0"
    by_session = parts[0].startswith("RPE1_Recovery")
    if m := (_SESSION if by_session else _WEEK).search(name):
        week = int(m[1])
    if name.startswith("Day_0_"):
        dose, week = "d0", 0
    g = _GENOTYPE.search(name)
    return DataFile(
        path=path,
        size=size,
        folder=parts[0],
        type=_type_of(parts),
        assay=assay,
        dose=dose,
        week=week,
        genotype=g[1] if g else None,
    )


def _plate(p: dict[str, Any]) -> DataFile:
    label = p.get("label") or {}
    # "#2" is the measurement number, not a replicate; the site drops it too.
    title = re.sub(r"\s*·\s*#\d+$", "", label.get("text") or "").strip()
    return DataFile(
        path=p["path"],
        size=0,
        folder=p["experiment"],
        type="plate",
        assay="cell_painting",
        week=label.get("week"),
        title=title or p.get("plate_id") or p["path"].rsplit("/", 1)[-1],
        measured_at=(p.get("measured_at") or "")[:10] or None,
    )


def build_index(search_jsonl: str, catalog: dict[str, Any]) -> FileIndex:
    files = [_plate(p) for p in catalog["plates"]]
    folders: set[str] = set()
    for line in search_jsonl.splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        path: str = row["p"]
        if "/" in path or row["t"] == "d":
            folders.add(path.split("/", 1)[0])
        # A plate's own parts (thumbnails, XML) are reached from its page.
        if row["t"] == "f" and "/cell_painting/extracted/" not in path:
            files.append(parse_file(path, row["s"]))
    return FileIndex(
        files=files,
        folders=sorted(folders),
        crawled_at=(catalog.get("index_crawled_at") or "")[:10] or None,
    )


def _client() -> httpx.AsyncClient:
    """A new client per refresh. Tests replace this to fake Globus."""
    return httpx.AsyncClient(timeout=FETCH_TIMEOUT_S)


_index: FileIndex | None = None
_next_fetch = 0.0


def reset() -> None:
    """Forget the index, for tests."""
    global _index, _next_fetch
    _index, _next_fetch = None, 0.0


async def get_index() -> FileIndex:
    global _index, _next_fetch
    if _index is not None and time.monotonic() < _next_fetch:
        return _index
    base = get_settings().globus_base_url.rstrip("/") + "/_lucid_index"
    try:
        async with _client() as client:
            search, catalog = await asyncio.gather(
                client.get(f"{base}/_search.jsonl"), client.get(f"{base}/catalog.json")
            )
        search.raise_for_status()
        catalog.raise_for_status()
        _index = build_index(search.text, catalog.json())
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as e:
        logger.warning("file index: refresh failed: %r", e)
        if _index is None:
            raise IndexUnavailableError from e
        _next_fetch = time.monotonic() + RETRY_S
        return _index
    _next_fetch = time.monotonic() + INDEX_TTL_S
    return _index


async def drop_missing(files: list[DataFile]) -> list[DataFile]:
    """`files` without those the collection answers 404 for.

    Only a 404 removes a file; a slow or failing check leaves it in. Plates are
    folders, which HTTPS cannot check, and stay in too.
    """
    base = get_settings().globus_base_url.rstrip("/")
    gone: set[str] = set()
    limit = asyncio.Semaphore(CHECK_PARALLEL)

    async def check(client: httpx.AsyncClient, f: DataFile) -> None:
        async with limit:
            try:
                res = await client.head(f"{base}/{quote(f.path)}")
            except httpx.HTTPError:
                return
            if res.status_code == 404:
                gone.add(f.path)

    async with _client() as client:
        try:
            await asyncio.wait_for(
                asyncio.gather(*(check(client, f) for f in files if f.type != "plate")),
                CHECK_TIMEOUT_S,
            )
        except TimeoutError:
            logger.warning("file index: link check timed out")
    if gone:
        logger.warning("file index: %d listed files are gone; rebuild it", len(gone))
    return [f for f in files if f.path not in gone]


def _norm(text: str) -> str:
    text = re.sub(r"[^a-z0-9]", "", text.lower())
    return text.replace("experiment", "exp")


def resolve_experiment(name: str, index: FileIndex) -> tuple[str, ...] | None:
    """Collection folders for a site slug, dataset id, title or folder name."""
    table: dict[str, tuple[str, ...]] = {_norm(f): (f,) for f in index.folders}
    table |= {_norm(a): SLUG_FOLDERS[s] for a, s in ALIASES.items()}
    table |= {_norm(s): f for s, f in SLUG_FOLDERS.items()}
    return table.get(_norm(name))


def normalise_dose(dose: str) -> str:
    """ "E", "de", "dE" -> "dE"; "control", "0" -> "d0"; "0.001" -> "dA"."""
    d = dose.strip()
    if d.lower() in ("0", "control", "ctrl", "d0"):
        return "d0"
    if d in RATE_CODES:
        return RATE_CODES[d]
    if m := re.fullmatch(r"[dD]?([A-Ja-j])", d):
        return f"d{m[1].upper()}"
    return d


def common_folder(files: list[DataFile]) -> str:
    """The deepest folder holding every file; "" if they share none."""
    if not files:
        return ""
    split = [f.path.split("/")[:-1] for f in files]
    out: list[str] = []
    for level in zip(*split, strict=False):
        if len(set(level)) > 1:
            break
        out.append(level[0])
    return "/".join(out)
