#!/usr/bin/env python3
"""Build the SQLite pathway database from prerank result tables.

Loads MSigDB Hallmark 2020, Reactome 2022, and GO Biological Process 2023.
Dose strings are stored as text. This script does not call gseapy and does
not modify the result tables or lucid_expression.db.

Re-runnable: drops and recreates only the pathway database.

Usage:
    cd lucid-rag-app-dev
    python scripts/build_pathway_db.py
"""

from __future__ import annotations

import csv
import logging
import os
import sqlite3
import sys
import time
from pathlib import Path


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)-8s %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger(__name__)

csv.field_size_limit(min(sys.maxsize, 2**31 - 1))

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
REPO_ROOT = Path(__file__).resolve().parent.parent
WEBAPP_ROOT = REPO_ROOT.parent
NFS_ROOT = Path("/nfs/ml_lab/projects/ml_lab/LUCID")

COMBINED_TSV = WEBAPP_ROOT / "pathway_generation" / "tables" / "gsea_prerank_results.tsv"
EXP4_TSV = (
    NFS_ROOT
    / "Study_RPE1_CDKN1A_Knockout1_RNA"
    / "PathwayAnalysis"
    / "tables"
    / "gsea_prerank_results.tsv"
)
DB_PATH = REPO_ROOT / "data" / "lucid_pathway.db"
BUILD_PATH = REPO_ROOT / "data" / "lucid_pathway.db.building"
EXPRESSION_DB = REPO_ROOT / "data" / "lucid_expression.db"

LIBRARIES = (
    "MSigDB_Hallmark_2020",
    "Reactome_2022",
    "GO_Biological_Process_2023",
)
HALLMARK = "MSigDB_Hallmark_2020"

# genotype in the Experiment 4 file -> Gene Explorer dataset id.
EXP4_DATASETS = {
    "WT": "rpe1_exp4_wt",
    "KO": "rpe1_exp4_ko",
}

# Distinct (dataset_id, dose, week) contrasts. Each Hallmark contrast has 50 terms.
EXPECTED_CONTRASTS = {
    "rpe1_exp4_ko": 45,
    "rpe1_exp4_wt": 45,
    "rpe1_ko_vs_wt": 55,
    "rpe1_exp1": 45,
    "rpe1_exp2": 45,
    "rpe1_exp3": 44,
    "rpe1_recovery1": 70,
    "huvec_exp1": 15,
    "fibroblast_exp1": 12,
    "fibroblast_exp2": 19,
}

SCHEMA_SQL = """
DROP TABLE IF EXISTS pathways;
DROP TABLE IF EXISTS terms;

CREATE TABLE pathways (
    library     TEXT NOT NULL,
    dataset_id  TEXT NOT NULL,
    term        TEXT NOT NULL,
    dose        TEXT NOT NULL,
    week        INTEGER NOT NULL,
    nes         REAL,
    fdr         REAL
);

CREATE TABLE terms (
    library TEXT NOT NULL,
    term    TEXT NOT NULL,
    PRIMARY KEY (library, term)
);
"""

INDEX_SQL = """
CREATE INDEX idx_pathways_term ON pathways(library, term, dataset_id, week, dose);
"""

Row = tuple[str, str, str, str, int, float | None, float | None]


def _float_or_none(val: str) -> float | None:
    """Convert a string to float, treating empty strings and NA as None."""
    if val == "" or val == "NA" or val == "nan" or val == "NaN":
        return None
    return float(val)


def _require_columns(path: Path, fieldnames: list[str] | None, required: tuple[str, ...]) -> None:
    present = set(fieldnames or [])
    missing = [name for name in required if name not in present]
    if missing:
        raise SystemExit(f"{path} is missing columns: {', '.join(missing)}")


def _row_from_fields(
    path: Path,
    line_no: int,
    library: str,
    dataset_id: str,
    dose: str,
    week_text: str,
    term: str,
    nes_text: str,
    fdr_text: str,
) -> Row:
    if library not in LIBRARIES:
        raise SystemExit(f"{path}:{line_no} unexpected library {library!r}")
    if dose == "":
        raise SystemExit(f"{path}:{line_no} row has an empty dose")
    if term == "":
        raise SystemExit(f"{path}:{line_no} row has an empty term")
    try:
        week = int(week_text)
    except ValueError as exc:
        raise SystemExit(f"{path}:{line_no} week is not an integer: {week_text!r}") from exc
    return (
        library,
        dataset_id,
        term,
        dose,
        week,
        _float_or_none(nes_text),
        _float_or_none(fdr_text),
    )


def iter_combined(path: Path):
    """Rows whose dataset_id is already set. Dose is kept as text."""
    with path.open(newline="") as fh:
        reader = csv.DictReader(fh, delimiter="\t")
        _require_columns(
            path,
            reader.fieldnames,
            ("dataset_id", "dose", "week", "library", "Term", "NES", "FDR q-val"),
        )
        for line_no, row in enumerate(reader, start=2):
            dataset_id = row["dataset_id"]
            if not dataset_id:
                raise SystemExit(f"{path}:{line_no} row has no dataset_id")
            yield _row_from_fields(
                path,
                line_no,
                row["library"],
                dataset_id,
                row["dose"],
                row["week"],
                row["Term"],
                row["NES"],
                row["FDR q-val"],
            )


def iter_experiment4(path: Path):
    """Experiment 4 rows. genotype selects the dataset. dose_Gy is ignored."""
    with path.open(newline="") as fh:
        reader = csv.DictReader(fh, delimiter="\t")
        _require_columns(
            path,
            reader.fieldnames,
            ("genotype", "dose", "week", "library", "Term", "NES", "FDR q-val"),
        )
        for line_no, row in enumerate(reader, start=2):
            genotype = row["genotype"]
            dataset_id = EXP4_DATASETS.get(genotype)
            if dataset_id is None:
                raise SystemExit(
                    f"{path}:{line_no} unexpected genotype {genotype!r}; expected WT or KO"
                )
            yield _row_from_fields(
                path,
                line_no,
                row["library"],
                dataset_id,
                row["dose"],
                row["week"],
                row["Term"],
                row["NES"],
                row["FDR q-val"],
            )


def insert_rows(conn: sqlite3.Connection, rows) -> int:
    cursor = conn.cursor()
    batch: list[Row] = []
    total = 0
    for row in rows:
        batch.append(row)
        if len(batch) >= 20_000:
            cursor.executemany("INSERT INTO pathways VALUES (?,?,?,?,?,?,?)", batch)
            total += len(batch)
            batch.clear()
            if total % 200_000 == 0:
                conn.commit()
                log.info("  inserted %s rows", f"{total:,}")
    if batch:
        cursor.executemany("INSERT INTO pathways VALUES (?,?,?,?,?,?,?)", batch)
        total += len(batch)
    conn.commit()
    return total


def check_loaded(conn: sqlite3.Connection) -> list[str]:
    """Return a list of check failures. Empty means the load matches the plan."""
    errors: list[str] = []

    libraries = [row[0] for row in conn.execute("SELECT DISTINCT library FROM pathways ORDER BY library")]
    if set(libraries) != set(LIBRARIES):
        errors.append(f"libraries {libraries} do not match {list(LIBRARIES)}")

    for library in LIBRARIES:
        term_count = conn.execute(
            "SELECT COUNT(*) FROM terms WHERE library = ?", (library,)
        ).fetchone()[0]
        distinct_terms = conn.execute(
            "SELECT COUNT(DISTINCT term) FROM pathways WHERE library = ?", (library,)
        ).fetchone()[0]
        log.info("%s terms: %s", library, f"{term_count:,}")
        if term_count != distinct_terms:
            errors.append(f"{library} terms table has {term_count} rows, pathways have {distinct_terms}")
        if library == HALLMARK and term_count != 50:
            errors.append(f"expected 50 Hallmark terms, found {term_count}")
        if library != HALLMARK and term_count <= 50:
            errors.append(f"{library} has {term_count} terms, expected more than 50")

    duplicate = conn.execute(
        """
        SELECT library, dataset_id, term, dose, week, COUNT(*) AS n
        FROM pathways
        GROUP BY library, dataset_id, term, dose, week
        HAVING n > 1
        LIMIT 1
        """
    ).fetchone()
    if duplicate is not None:
        errors.append(f"duplicate pathway row {duplicate}")

    hallmark_rows = conn.execute(
        """
        SELECT dataset_id, dose, week, COUNT(*) AS n
        FROM pathways
        WHERE library = ?
        GROUP BY dataset_id, dose, week
        """,
        (HALLMARK,),
    ).fetchall()
    counts: dict[str, int] = {}
    hallmark_contrasts: set[tuple[str, str, int]] = set()
    for dataset_id, dose, week, n in hallmark_rows:
        counts[dataset_id] = counts.get(dataset_id, 0) + 1
        hallmark_contrasts.add((dataset_id, dose, week))
        if n != 50:
            errors.append(f"Hallmark {dataset_id} {dose} week {week} has {n} terms, expected 50")

    if set(counts) != set(EXPECTED_CONTRASTS):
        errors.append(
            "Hallmark dataset ids "
            f"{sorted(counts)} do not match {sorted(EXPECTED_CONTRASTS)}"
        )
    for dataset_id, expected in EXPECTED_CONTRASTS.items():
        found = counts.get(dataset_id, 0)
        if found != expected:
            errors.append(f"Hallmark {dataset_id} has {found} contrasts, expected {expected}")

    for library in LIBRARIES:
        if library == HALLMARK:
            continue
        contrasts = {
            (dataset_id, dose, week)
            for dataset_id, dose, week in conn.execute(
                """
                SELECT dataset_id, dose, week
                FROM pathways
                WHERE library = ?
                GROUP BY dataset_id, dose, week
                """,
                (library,),
            )
        }
        if contrasts != hallmark_contrasts:
            missing = len(hallmark_contrasts - contrasts)
            extra = len(contrasts - hallmark_contrasts)
            errors.append(
                f"{library} contrasts differ from Hallmark (missing {missing}, extra {extra})"
            )

    exp3_week6 = conn.execute(
        "SELECT COUNT(*) FROM pathways WHERE dataset_id = 'rpe1_exp3' AND week = 6"
    ).fetchone()[0]
    if exp3_week6 != 0:
        errors.append(f"Experiment 3 has {exp3_week6} week-6 rows")

    ko_week0 = {
        row[0]
        for row in conn.execute(
            """
            SELECT DISTINCT dose FROM pathways
            WHERE dataset_id = 'rpe1_ko_vs_wt' AND week = 0
            """
        )
    }
    if ko_week0 != {"d0"}:
        errors.append(f"KO vs WT week 0 doses are {sorted(ko_week0)}, expected only d0")

    recovery_s8 = {
        row[0]
        for row in conn.execute(
            """
            SELECT DISTINCT dose FROM pathways
            WHERE dataset_id = 'rpe1_recovery1' AND week = 8
            """
        )
    }
    if recovery_s8 != {"dA", "dB", "dC", "dD", "dE"}:
        errors.append(f"Recovery session 8 doses are {sorted(recovery_s8)}, expected dA-dE")

    if not EXPRESSION_DB.exists():
        errors.append(f"expression database not found: {EXPRESSION_DB}")
        return errors

    log.info("Comparing dose strings with %s", EXPRESSION_DB)
    expr = sqlite3.connect(f"file:{EXPRESSION_DB}?mode=ro", uri=True)
    try:
        expression_doses: dict[str, set[str]] = {}
        for dataset_id, dose in expr.execute(
            "SELECT DISTINCT dataset_id, dose FROM expression"
        ):
            expression_doses.setdefault(dataset_id, set()).add(dose)
    finally:
        expr.close()

    for library in LIBRARIES:
        pathway_doses: dict[str, set[str]] = {}
        for dataset_id, dose in conn.execute(
            "SELECT DISTINCT dataset_id, dose FROM pathways WHERE library = ?",
            (library,),
        ):
            pathway_doses.setdefault(dataset_id, set()).add(dose)
        for dataset_id in EXPECTED_CONTRASTS:
            found = pathway_doses.get(dataset_id, set())
            expected = expression_doses.get(dataset_id, set())
            if found != expected:
                errors.append(
                    f"{library} {dataset_id} doses {sorted(found)} "
                    f"do not match expression doses {sorted(expected)}"
                )

    return errors


def install_database(built: Path) -> None:
    """Replace the live database. Move any WAL aside so it is not replayed onto the new file."""
    for suffix in ("-wal", "-shm"):
        side = Path(str(built) + suffix)
        if side.exists():
            side.unlink()
    for suffix in ("-wal", "-shm"):
        live = Path(str(DB_PATH) + suffix)
        if live.exists():
            retired = live.with_name(live.name + ".retired")
            if retired.exists():
                retired.unlink()
            live.replace(retired)
    os.replace(built, DB_PATH)


def main() -> None:
    for path in (COMBINED_TSV, EXP4_TSV):
        if not path.exists():
            log.error("Result table not found: %s", path)
            sys.exit(1)

    log.info("Combined table: %s", COMBINED_TSV)
    log.info("Experiment 4 table: %s", EXP4_TSV)
    log.info("Output database: %s", DB_PATH)

    t0 = time.time()
    if BUILD_PATH.exists():
        BUILD_PATH.unlink()

    conn = sqlite3.connect(str(BUILD_PATH))
    total = 0
    try:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA synchronous=OFF")
        log.info("Creating schema...")
        conn.executescript(SCHEMA_SQL)

        log.info("Loading combined table...")
        total += insert_rows(conn, iter_combined(COMBINED_TSV))
        log.info("Loading Experiment 4...")
        total += insert_rows(conn, iter_experiment4(EXP4_TSV))
        log.info("Loaded %s rows", f"{total:,}")

        log.info("Building term list...")
        conn.execute("INSERT INTO terms SELECT DISTINCT library, term FROM pathways")
        conn.commit()

        log.info("Creating indexes...")
        conn.executescript(INDEX_SQL)

        log.info("Checking loaded rows...")
        errors = check_loaded(conn)
        if errors:
            for message in errors:
                log.error("Check failed: %s", message)
            sys.exit(1)

        conn.execute("ANALYZE")
        conn.execute("VACUUM")
        term_count = conn.execute("SELECT COUNT(*) FROM terms").fetchone()[0]
    finally:
        conn.close()

    install_database(BUILD_PATH)

    elapsed = time.time() - t0
    db_size_mb = DB_PATH.stat().st_size / (1024 * 1024)
    log.info(
        "Done! %s rows, %s terms, %.1f MB, %.1f seconds",
        f"{total:,}",
        f"{term_count:,}",
        db_size_mb,
        elapsed,
    )


if __name__ == "__main__":
    main()
