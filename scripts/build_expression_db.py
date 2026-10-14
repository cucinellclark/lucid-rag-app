#!/usr/bin/env python3
"""Build the SQLite expression database from standardized DESeq2 source files.

Reads all *_diffexp.txt files from data/source/ and writes a single
lucid_expression.db into data/.

Re-runnable: drops and recreates all tables on each run.

Usage:
    cd lucid-rag-app-dev
    uv run python scripts/build_expression_db.py
"""

from __future__ import annotations

import logging
import re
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

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
REPO_ROOT = Path(__file__).resolve().parent.parent
SOURCE_DIR = REPO_ROOT / "data" / "source"
DB_PATH = REPO_ROOT / "data" / "lucid_expression.db"

# ---------------------------------------------------------------------------
# Study definitions
# ---------------------------------------------------------------------------
# Each entry: (filename_stem, study_id, display_name, cell_type, description)
STUDIES = [
    (
        "Fibroblast_Experiment1",
        "fibroblast_exp1",
        "Fibroblast Experiment 1",
        "Fibroblast",
        "DESeq2 differential expression vs control (doses dA-dE)",
    ),
    (
        "Fibroblast_Experiment2",
        "fibroblast_exp2",
        "Fibroblast Experiment 2",
        "Fibroblast",
        "DESeq2 differential expression vs control (doses dA-dE)",
    ),
    (
        "HUVEC_Experiment1",
        "huvec_exp1",
        "HUVEC Experiment 1",
        "HUVEC",
        "DESeq2 differential expression vs control (doses dA-dE, weeks 1-3)",
    ),
    (
        "RPE1_Experiment1",
        "rpe1_exp1",
        "RPE1 Experiment 1",
        "RPE1",
        "DESeq2 differential expression vs control (doses dA-dE, weeks 1-9)",
    ),
    (
        "RPE1_Experiment2",
        "rpe1_exp2",
        "RPE1 Experiment 2",
        "RPE1",
        "DESeq2 differential expression vs control (doses dF-dJ, weeks 1-9)",
    ),
    (
        "RPE1_Experiment3",
        "rpe1_exp3",
        "RPE1 Experiment 3",
        "RPE1",
        "DESeq2 differential expression vs control (numeric Gy doses, weeks 1-10)",
    ),
    (
        "RPE1_Recovery1",
        "rpe1_recovery1",
        "RPE1 Recovery 1",
        "RPE1",
        "DESeq2 differential expression vs control (doses dA-dJ, sessions S1-S8)",
    ),
    (
        "RPE1_Experiment4_KO",
        "rpe1_exp4_ko",
        "RPE1 Experiment 4 — CDKN1A Knockout",
        "RPE1",
        "DESeq2 differential expression vs control, CDKN1A KO genotype (doses dF-dJ, weeks 1-9)",
    ),
    (
        "RPE1_Experiment4_WT",
        "rpe1_exp4_wt",
        "RPE1 Experiment 4 — Wild Type",
        "RPE1",
        "DESeq2 differential expression vs control, WT genotype (doses dF-dJ, weeks 1-9)",
    ),
    (
        "RPE1_KOvsWT",
        "rpe1_ko_vs_wt",
        "RPE1 KO vs WT",
        "RPE1",
        "DESeq2 KO vs WT at each dose (d0 weeks 0-9, dF-dJ weeks 1-9)",
    ),
]

# ---------------------------------------------------------------------------
# Condition parsers
# ---------------------------------------------------------------------------

# Pattern: dX_WN  (used by most studies)
_RE_DOSE_WEEK = re.compile(r"^(d[A-J])_W(\d+)$")
# Pattern: WN_dose  (RPE1 Experiment 3)
_RE_WEEK_DOSE = re.compile(r"^W(\d+)_(.+)$")
# Pattern: SN_dX  (RPE1 Recovery 1)
_RE_SESSION_DOSE = re.compile(r"^S(\d+)_(d[A-J])$")

# Pattern: KO_vs_WT_dX_WN  (RPE1 KO vs WT at a dose and week)
_RE_KO_VS_WT = re.compile(r"^KO_vs_WT_(d[0A-J])_W(\d+)$")
# Legacy d0-only labels, kept so an older source file still loads.
_RE_KO_VS_WT_LEGACY = re.compile(r"^KO_vs_WT_W(\d+)$")


def parse_condition(condition: str, study_id: str) -> tuple[str, int]:
    """Parse a condition string into (dose, week_int).

    Returns (dose_string, week_as_integer).
    """
    if study_id == "rpe1_exp3":
        m = _RE_WEEK_DOSE.match(condition)
        if m:
            return m.group(2), int(m.group(1))
        raise ValueError(f"Cannot parse RPE1 Exp3 condition: {condition!r}")

    if study_id == "rpe1_recovery1":
        m = _RE_SESSION_DOSE.match(condition)
        if m:
            return m.group(2), int(m.group(1))
        raise ValueError(f"Cannot parse RPE1 Recovery condition: {condition!r}")

    if study_id == "rpe1_ko_vs_wt":
        m = _RE_KO_VS_WT.match(condition)
        if m:
            return m.group(1), int(m.group(2))
        m = _RE_KO_VS_WT_LEGACY.match(condition)
        if m:
            return "d0", int(m.group(1))
        raise ValueError(f"Cannot parse RPE1 KO vs WT condition: {condition!r}")

    # Default: dX_WN
    m = _RE_DOSE_WEEK.match(condition)
    if m:
        return m.group(1), int(m.group(2))
    raise ValueError(f"Cannot parse condition: {condition!r}")


# ---------------------------------------------------------------------------
# Schema
# ---------------------------------------------------------------------------
SCHEMA_SQL = """
DROP TABLE IF EXISTS expression;
DROP TABLE IF EXISTS datasets;
DROP TABLE IF EXISTS studies;
DROP TABLE IF EXISTS genes;

CREATE TABLE studies (
    study_id    TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    description TEXT,
    cell_type   TEXT
);

CREATE TABLE datasets (
    dataset_id  TEXT PRIMARY KEY,
    study_id    TEXT NOT NULL REFERENCES studies(study_id),
    name        TEXT NOT NULL,
    description TEXT,
    source_file TEXT
);

CREATE TABLE expression (
    dataset_id      TEXT    NOT NULL REFERENCES datasets(dataset_id),
    gene            TEXT    NOT NULL,
    baseMean        REAL,
    log2FoldChange  REAL,
    lfcSE           REAL,
    stat            REAL,
    pvalue          REAL,
    padj            REAL,
    condition       TEXT,
    dose            TEXT,
    week            INTEGER
);

CREATE TABLE genes (
    gene TEXT PRIMARY KEY
);
"""

INDEX_SQL = """
CREATE INDEX idx_expression_gene ON expression(gene);
CREATE INDEX idx_expression_dataset_gene ON expression(dataset_id, gene);
CREATE INDEX idx_expression_dataset ON expression(dataset_id);
"""


def _float_or_none(val: str) -> float | None:
    """Convert a string to float, treating empty strings and 'NA' as None."""
    if val == "" or val == "NA" or val == "nan" or val == "NaN":
        return None
    try:
        return float(val)
    except ValueError:
        return None


def ingest_file(
    conn: sqlite3.Connection,
    filepath: Path,
    study_id: str,
    dataset_id: str,
) -> int:
    """Read a diffexp TSV and insert rows into the expression table.

    Returns the number of rows inserted.
    """
    cursor = conn.cursor()
    batch: list[tuple[str, str, float | None, float | None, float | None,
                       float | None, float | None, float | None,
                       str, str, int]] = []
    batch_size = 50_000
    total = 0
    errors = 0

    with open(filepath, "r") as fh:
        header = fh.readline().strip().split("\t")
        # Identify column indices
        col_idx = {name: i for i, name in enumerate(header)}

        # Core columns
        gene_i = col_idx["Gene"]
        bm_i = col_idx["baseMean"]
        lfc_i = col_idx["log2FoldChange"]
        se_i = col_idx["lfcSE"]
        stat_i = col_idx["stat"]
        pval_i = col_idx["pvalue"]
        padj_i = col_idx["padj"]
        cond_i = col_idx["Condition"]

        # RPE1_Recovery1 has explicit Dose/Week columns, but we parse from
        # Condition for consistency across all studies.

        for line in fh:
            fields = line.rstrip("\n").split("\t")
            if len(fields) < 8:
                continue

            condition = fields[cond_i]
            try:
                dose, week = parse_condition(condition, study_id)
            except ValueError:
                errors += 1
                if errors <= 5:
                    log.warning("Parse error in %s: %r", filepath.name, condition)
                continue

            batch.append((
                dataset_id,
                fields[gene_i],
                _float_or_none(fields[bm_i]),
                _float_or_none(fields[lfc_i]),
                _float_or_none(fields[se_i]),
                _float_or_none(fields[stat_i]),
                _float_or_none(fields[pval_i]),
                _float_or_none(fields[padj_i]),
                condition,
                dose,
                week,
            ))

            if len(batch) >= batch_size:
                cursor.executemany(
                    "INSERT INTO expression VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                    batch,
                )
                total += len(batch)
                batch.clear()

        # Flush remaining
        if batch:
            cursor.executemany(
                "INSERT INTO expression VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                batch,
            )
            total += len(batch)

    conn.commit()
    if errors > 0:
        log.warning("  %d condition parse errors in %s", errors, filepath.name)
    return total


def main() -> None:
    if not SOURCE_DIR.exists():
        log.error("Source directory not found: %s", SOURCE_DIR)
        sys.exit(1)

    log.info("Source directory: %s", SOURCE_DIR)
    log.info("Output database: %s", DB_PATH)
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)

    t0 = time.time()

    conn = sqlite3.connect(str(DB_PATH))
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=OFF")
    conn.execute("PRAGMA cache_size=-256000")  # 256 MB cache

    # Create schema
    log.info("Creating schema...")
    conn.executescript(SCHEMA_SQL)

    grand_total = 0

    for stem, study_id, display_name, cell_type, description in STUDIES:
        diffexp_file = SOURCE_DIR / f"{stem}_diffexp.txt"
        if not diffexp_file.exists():
            log.warning("File not found, skipping: %s", diffexp_file)
            continue

        dataset_id = study_id  # one dataset per study

        # Insert study
        conn.execute(
            "INSERT INTO studies VALUES (?, ?, ?, ?)",
            (study_id, display_name, description, cell_type),
        )
        # Insert dataset
        conn.execute(
            "INSERT INTO datasets VALUES (?, ?, ?, ?, ?)",
            (dataset_id, study_id, display_name, description, diffexp_file.name),
        )
        conn.commit()

        log.info("Ingesting %s ...", diffexp_file.name)
        count = ingest_file(conn, diffexp_file, study_id, dataset_id)
        grand_total += count
        log.info("  -> %s rows inserted", f"{count:,}")

    # Build gene list
    log.info("Building gene list...")
    conn.execute("INSERT INTO genes SELECT DISTINCT gene FROM expression")
    gene_count = conn.execute("SELECT COUNT(*) FROM genes").fetchone()[0]
    log.info("  -> %s unique genes", f"{gene_count:,}")
    conn.commit()

    # Create indexes
    log.info("Creating indexes...")
    conn.executescript(INDEX_SQL)

    # Compact
    log.info("Optimizing database...")
    conn.execute("ANALYZE")
    conn.execute("VACUUM")
    conn.close()

    elapsed = time.time() - t0
    db_size_mb = DB_PATH.stat().st_size / (1024 * 1024)
    log.info(
        "Done! %s total rows, %s genes, %.0f MB, %.1f seconds",
        f"{grand_total:,}",
        f"{gene_count:,}",
        db_size_mb,
        elapsed,
    )


if __name__ == "__main__":
    main()
