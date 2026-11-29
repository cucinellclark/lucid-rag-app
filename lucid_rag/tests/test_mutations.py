import csv
from pathlib import Path

from lucid_rag.app.mutations import missing_libraries, read_counts

COUNTS = (
    Path(__file__).resolve().parents[2]
    / "data"
    / "mutations"
    / "all_experiments_mutation_counts.tsv"
)

CONTAMINATED = {"WT_DNA_dJ_week_5", "DNA_WT_dI_week_9", "DNA_WT_dJ_week_9"}


def test_four_experiment_table_has_38_libraries() -> None:
    rows = read_counts(COUNTS)
    assert len(rows) == 38
    assert [sum(row.experiment == exp for row in rows) for exp in (1, 2, 3, 4)] == [5, 5, 14, 14]
    with COUNTS.open(newline="") as handle:
        raw = list(csv.DictReader(handle, delimiter="\t"))
    assert all(row.n_snp + row.n_indel == int(source["n_mosaic"]) for row, source in zip(rows, raw, strict=True))
    mosaic = {
        1: (159, 18, 0),
        2: (705, 76, 0),
        3: (3912, 384, 4),
        4: (600, 153, 1),
    }
    for experiment, (snp, indel, large) in mosaic.items():
        group = [row for row in rows if row.experiment == experiment]
        assert sum(row.n_snp for row in group) == snp
        assert sum(row.n_indel for row in group) == indel
        assert sum(row.n_large_indel for row in group) == large
        assert all(row.n_large_indel <= row.n_indel for row in group)
        assert all(row.n_snp + row.n_indel >= row.n_large_indel for row in group)


def test_bar_height_is_snp_plus_indel() -> None:
    rows = read_counts(COUNTS)
    assert all(row.n_snp + row.n_indel > 0 or row.sample == "RPE1_DNA_dE_W1_R2" for row in rows)
    # n_mosaic is not on the model. The stacked bar is SNP + indel.
    week1 = [row for row in rows if row.experiment == 3 and row.week == 1]
    totals = sorted(row.n_snp + row.n_indel for row in week1)
    assert totals == [4, 6, 6, 8, 10]


def test_control_panels() -> None:
    rows = read_counts(COUNTS)
    assert {row.n_controls for row in rows if row.experiment in (1, 2)} == {5}
    assert {row.n_controls for row in rows if row.experiment in (3, 4)} == {3}


def test_contaminated_libraries_keep_filename_genotype() -> None:
    rows = read_counts(COUNTS)
    flagged = [row for row in rows if row.contaminated]
    assert {row.sample for row in flagged} == CONTAMINATED
    assert all(row.genotype == "WT" and row.nick_genotype == "KO" for row in flagged)
    untouched = next(row for row in rows if row.sample == "WT_DNA_dJ_week_1")
    assert untouched.genotype == "WT" and untouched.nick_genotype == "WT"
    assert not untouched.contaminated
    knockout = next(row for row in rows if row.sample == "DNA_KO_dF_week_9")
    assert knockout.genotype == "KO" and knockout.n_large_indel == 1 and knockout.n_indel == 9


def test_experiment_3_week_5_dose_1_is_missing() -> None:
    rows = read_counts(COUNTS)
    assert not any(row.sample == "1_wk5" or (row.experiment == 3 and row.dose == "1" and row.week == 5) for row in rows)
    missing = missing_libraries(rows)
    assert len(missing) == 1
    assert missing[0].sample == "1_wk5"
    assert missing[0].dose == "1" and missing[0].week == 5
    # The rest of that dose stays.
    dose_1 = [row.week for row in rows if row.experiment == 3 and row.dose == "1"]
    assert dose_1 == [1, 10]
