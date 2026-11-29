#!/usr/bin/env python3
"""Build the RPE1 Experiment 4 single-cell SQLite database.

Reads the week-9 KO-versus-WT differential expression table and the two
preranked GSEA tables, copies those CSVs into data/source/scrna/, and writes
data/lucid_scrna.db. Does not open lucid_expression.db or lucid_pathway.db.

Usage:
    cd lucid-rag-app-dev
    uv run python scripts/build_scrna_db.py
"""

from __future__ import annotations

import csv
import logging
import math
import os
import shutil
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
# Paths. The script reads these analysis files. Copies live under data/source
# so the app tree can be rebuilt without the analysis checkout.
# ---------------------------------------------------------------------------
REPO_ROOT = Path(__file__).resolve().parent.parent
ANALYSIS = Path("/home/ac.cucinell/LUCID/SingleCellRNASeqAnalysis_RPE12026")

DE_CSV = ANALYSIS / "results_de" / "by_phase" / "de_all_doses_phases_long.csv"
GSEA_CSV = ANALYSIS / "results_pathways" / "by_phase" / "gsea_all_contrasts.csv"
ABC_CSV = ANALYSIS / "results_pathways" / "abc_intersection" / "gsea_all.csv"
FIGURE_DIR = ANALYSIS / "powerpoint_pack" / "figures"

SOURCE_DIR = REPO_ROOT / "data" / "source" / "scrna"
PUBLIC_DIR = REPO_ROOT / "frontend" / "public" / "single-cell"
DB_PATH = REPO_ROOT / "data" / "lucid_scrna.db"
BUILD_PATH = REPO_ROOT / "data" / "lucid_scrna.db.building"

# Corrected sample map (2026-10-21): no wild type at D or E, so no KO vs WT there.
DOSES = ("0", "A", "B", "C")
PHASES = ("G1", "S", "G2M")
COLLECTIONS = ("hallmark", "reactome", "go_bp")
CLEAN_DOSES = ("A", "B", "C")
EMT = "HALLMARK_EPITHELIAL_MESENCHYMAL_TRANSITION"

DE_COLUMNS = ("gene", "dose", "phase", "avg_log2FC", "pct.1", "pct.2", "p_val_adj")
GSEA_COLUMNS = ("dose", "phase", "collection", "pathway", "padj", "score")

SCHEMA_SQL = """
DROP TABLE IF EXISTS de;
DROP TABLE IF EXISTS genes;
DROP TABLE IF EXISTS pathways;
DROP TABLE IF EXISTS pathway_terms;

CREATE TABLE genes (
    gene TEXT PRIMARY KEY
);

CREATE TABLE de (
    gene        TEXT NOT NULL,
    dose        TEXT NOT NULL,
    phase       TEXT NOT NULL,
    avg_log2fc  REAL,
    pct_ko      REAL,
    pct_wt      REAL,
    p_val_adj   REAL,
    PRIMARY KEY (gene, dose, phase)
);

CREATE TABLE pathways (
    source      TEXT NOT NULL,
    collection  TEXT NOT NULL,
    pathway     TEXT NOT NULL,
    dose        TEXT NOT NULL,
    phase       TEXT NOT NULL,
    padj        REAL,
    nes         REAL,
    PRIMARY KEY (source, collection, pathway, dose, phase)
);

CREATE TABLE pathway_terms (
    source      TEXT NOT NULL,
    collection  TEXT NOT NULL,
    pathway     TEXT NOT NULL,
    PRIMARY KEY (source, collection, pathway)
);
"""

INDEX_SQL = """
CREATE INDEX idx_de_gene ON de(gene, dose, phase);
CREATE INDEX idx_pathway_terms_browse ON pathway_terms(source, collection, pathway);
"""

DeRow = tuple[str, str, str, float | None, float | None, float | None, float | None]
PathwayRow = tuple[str, str, str, str, str, float | None, float | None]


def _float_or_none(val: str | None) -> float | None:
    if val is None:
        return None
    raw = val.strip()
    if raw == "" or raw.lower() in {"na", "nan", "null", "none"}:
        return None
    value = float(raw)
    if not math.isfinite(value):
        return None
    return value


def _require_columns(path: Path, fieldnames: list[str] | None, required: tuple[str, ...]) -> None:
    present = set(fieldnames or [])
    missing = [name for name in required if name not in present]
    if missing:
        raise SystemExit(f"{path} is missing columns: {', '.join(missing)}")


def _copy_sources() -> dict[str, Path]:
    """Copy the three result tables and the overview PNGs into the app tree."""
    SOURCE_DIR.mkdir(parents=True, exist_ok=True)
    PUBLIC_DIR.mkdir(parents=True, exist_ok=True)
    copied: dict[str, Path] = {}
    for src in (DE_CSV, GSEA_CSV, ABC_CSV):
        if not src.is_file():
            raise SystemExit(f"Source table not found: {src}")
        dest = SOURCE_DIR / src.name
        shutil.copy2(src, dest)
        copied[src.name] = dest
        log.info("Copied %s", dest.relative_to(REPO_ROOT))

    if not FIGURE_DIR.is_dir():
        raise SystemExit(f"Figure directory not found: {FIGURE_DIR}")
    figures = sorted(FIGURE_DIR.glob("*.png"))
    if len(figures) != 6:
        raise SystemExit(f"Expected 6 overview PNGs in {FIGURE_DIR}, found {len(figures)}")
    for src in figures:
        dest = PUBLIC_DIR / src.name
        shutil.copy2(src, dest)
        log.info("Copied %s", dest.relative_to(REPO_ROOT))
    return copied


def _load_de(conn: sqlite3.Connection, path: Path) -> int:
    rows: list[DeRow] = []
    genes: set[str] = set()
    seen: set[tuple[str, str, str]] = set()
    with path.open(newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        _require_columns(path, reader.fieldnames, DE_COLUMNS)
        for line_no, row in enumerate(reader, start=2):
            gene = row["gene"].strip()
            dose = row["dose"].strip()
            phase = row["phase"].strip()
            if gene == "":
                raise SystemExit(f"{path}:{line_no} row has an empty gene")
            if dose not in DOSES:
                raise SystemExit(f"{path}:{line_no} unexpected dose {dose!r}")
            if phase not in PHASES:
                raise SystemExit(f"{path}:{line_no} unexpected phase {phase!r}")
            key = (gene, dose, phase)
            if key in seen:
                raise SystemExit(f"{path}:{line_no} duplicate contrast for {gene} {dose} {phase}")
            seen.add(key)
            genes.add(gene)
            rows.append(
                (
                    gene,
                    dose,
                    phase,
                    _float_or_none(row["avg_log2FC"]),
                    _float_or_none(row["pct.1"]),
                    _float_or_none(row["pct.2"]),
                    _float_or_none(row["p_val_adj"]),
                )
            )
    conn.executemany(
        """
        INSERT INTO de (gene, dose, phase, avg_log2fc, pct_ko, pct_wt, p_val_adj)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        rows,
    )
    conn.executemany("INSERT INTO genes (gene) VALUES (?)", [(gene,) for gene in sorted(genes)])
    return len(rows)


def _load_pathways(conn: sqlite3.Connection, path: Path, source: str, allowed_doses: tuple[str, ...]) -> int:
    rows: list[PathwayRow] = []
    seen: set[tuple[str, str, str, str]] = set()
    with path.open(newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        _require_columns(path, reader.fieldnames, GSEA_COLUMNS)
        for line_no, row in enumerate(reader, start=2):
            dose = row["dose"].strip()
            phase = row["phase"].strip()
            collection = row["collection"].strip()
            pathway = row["pathway"].strip()
            if dose not in allowed_doses:
                raise SystemExit(f"{path}:{line_no} unexpected dose {dose!r}")
            if phase not in PHASES:
                raise SystemExit(f"{path}:{line_no} unexpected phase {phase!r}")
            if collection not in COLLECTIONS:
                raise SystemExit(f"{path}:{line_no} unexpected collection {collection!r}")
            if pathway == "":
                raise SystemExit(f"{path}:{line_no} row has an empty pathway")
            key = (collection, pathway, dose, phase)
            if key in seen:
                raise SystemExit(
                    f"{path}:{line_no} duplicate pathway {collection} {pathway} {dose} {phase}"
                )
            seen.add(key)
            rows.append(
                (
                    source,
                    collection,
                    pathway,
                    dose,
                    phase,
                    _float_or_none(row["padj"]),
                    _float_or_none(row["score"]),
                )
            )
    conn.executemany(
        """
        INSERT INTO pathways (source, collection, pathway, dose, phase, padj, nes)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        rows,
    )
    return len(rows)


def _check_loaded(conn: sqlite3.Connection) -> list[str]:
    """Return hard failures. CDKN1A gaps are logged, not failed."""
    errors: list[str] = []

    contrasts = conn.execute("SELECT DISTINCT dose, phase FROM de").fetchall()
    found = {(dose, phase) for dose, phase in contrasts}
    expected = {(dose, phase) for dose in DOSES for phase in PHASES}
    if found != expected:
        missing = sorted(expected - found)
        extra = sorted(found - expected)
        errors.append(f"gene contrasts are {found}, missing {missing}, extra {extra}")
    else:
        log.info("Gene contrasts: %s (4 doses x 3 phases)", len(found))

    pct_out = conn.execute(
        """
        SELECT COUNT(*) FROM de
        WHERE pct_ko < 0 OR pct_ko > 1 OR pct_wt < 0 OR pct_wt > 1
        """
    ).fetchone()[0]
    if pct_out:
        errors.append(f"{pct_out} detection fractions are outside 0 to 1")

    present = {
        (dose, phase)
        for dose, phase in conn.execute(
            "SELECT dose, phase FROM de WHERE gene = 'CDKN1A'"
        )
    }
    below = conn.execute(
        """
        SELECT dose, phase, avg_log2fc FROM de
        WHERE gene = 'CDKN1A' AND ABS(avg_log2fc) < 0.1
        """
    ).fetchall()
    if below:
        errors.append(f"CDKN1A rows below the |avg_log2FC| 0.1 filter: {below}")
    missing_cdkn = sorted(
        expected - present,
        key=lambda item: (DOSES.index(item[0]), PHASES.index(item[1])),
    )
    if not present:
        log.info(
            "CDKN1A is absent from all 12 contrasts. "
            "FindMarkers omits a gene when |avg_log2FC| < 0.1."
        )
    elif missing_cdkn:
        gap = ", ".join(f"{dose} {phase}" for dose, phase in missing_cdkn)
        log.info(
            "CDKN1A is present in %s of 12 contrasts. Absent from %s. "
            "FindMarkers omits a gene when |avg_log2FC| < 0.1, so those contrasts are not in the source table.",
            len(present),
            gap,
        )
    else:
        log.info("CDKN1A is present in all 12 contrasts.")

    for gene, sign, label in (
        ("CADM1", 1, "positive"),
        ("SLCO1B3", -1, "negative"),
    ):
        rows = conn.execute(
            """
            SELECT dose, phase, avg_log2fc FROM de
            WHERE gene = ? AND dose IN ('A', 'B', 'C')
            ORDER BY dose, phase
            """,
            (gene,),
        ).fetchall()
        got = {(dose, phase) for dose, phase, _ in rows}
        want = {(dose, phase) for dose in CLEAN_DOSES for phase in PHASES}
        if got != want:
            errors.append(f"{gene} A–C phases are {sorted(got)}, expected all 9")
            continue
        bad = [
            (dose, phase, lfc)
            for dose, phase, lfc in rows
            if lfc is None or (lfc > 0) != (sign > 0) or lfc == 0
        ]
        if bad:
            errors.append(f"{gene} is not {label} at A–C: {bad}")
        else:
            summary = ", ".join(f"{dose} {phase} {lfc:.3f}" for dose, phase, lfc in rows)
            log.info("%s is %s at A–C in every phase: %s", gene, label, summary)

    emt = conn.execute(
        """
        SELECT nes, padj FROM pathways
        WHERE source = 'abc' AND collection = 'hallmark'
          AND pathway = ? AND dose = 'ABC' AND phase = 'G1'
        """,
        (EMT,),
    ).fetchone()
    if emt is None or emt[0] is None or emt[0] <= 0:
        errors.append(f"Hallmark EMT ABC G1 NES is not positive: {emt}")
    else:
        log.info("Hallmark EMT ABC G1 NES = %.3f (padj %.3g)", emt[0], emt[1])

    return errors


def _install_database(built: Path) -> None:
    """Replace lucid_scrna.db only. Leave the expression and pathway databases alone."""
    for suffix in ("-wal", "-shm"):
        side = Path(str(built) + suffix)
        if side.exists():
            side.unlink()
    for suffix in ("-wal", "-shm"):
        live = Path(str(DB_PATH) + suffix)
        if live.exists():
            live.unlink()
    os.replace(built, DB_PATH)


def main() -> None:
    log.info("DE table: %s", DE_CSV)
    log.info("GSEA table: %s", GSEA_CSV)
    log.info("ABC table: %s", ABC_CSV)
    log.info("Output database: %s", DB_PATH)

    copied = _copy_sources()
    t0 = time.time()
    if BUILD_PATH.exists():
        BUILD_PATH.unlink()

    conn = sqlite3.connect(str(BUILD_PATH))
    try:
        conn.execute("PRAGMA journal_mode=DELETE")
        conn.execute("PRAGMA synchronous=OFF")
        log.info("Creating schema...")
        conn.executescript(SCHEMA_SQL)

        de_rows = _load_de(conn, copied[DE_CSV.name])
        log.info("Loaded %s gene rows", f"{de_rows:,}")
        gsea_rows = _load_pathways(conn, copied[GSEA_CSV.name], "contrast", DOSES)
        log.info("Loaded %s per-dose pathway rows", f"{gsea_rows:,}")
        abc_rows = _load_pathways(conn, copied[ABC_CSV.name], "abc", ("ABC",))
        log.info("Loaded %s A∩B∩C pathway rows", f"{abc_rows:,}")

        conn.execute(
            """
            INSERT INTO pathway_terms (source, collection, pathway)
            SELECT DISTINCT source, collection, pathway FROM pathways
            """
        )
        conn.commit()
        conn.executescript(INDEX_SQL)

        log.info("Checking loaded rows...")
        errors = _check_loaded(conn)
        if errors:
            for message in errors:
                log.error("Check failed: %s", message)
            raise SystemExit(1)

        conn.execute("ANALYZE")
        conn.execute("VACUUM")
        gene_count = conn.execute("SELECT COUNT(*) FROM genes").fetchone()[0]
        term_count = conn.execute("SELECT COUNT(*) FROM pathway_terms").fetchone()[0]
    finally:
        conn.close()

    _install_database(BUILD_PATH)
    elapsed = time.time() - t0
    size_mb = DB_PATH.stat().st_size / (1024 * 1024)
    log.info(
        "Done. %s genes, %s pathway terms, %.1f MB, %.1f seconds",
        f"{gene_count:,}",
        f"{term_count:,}",
        size_mb,
        elapsed,
    )


if __name__ == "__main__":
    main()
