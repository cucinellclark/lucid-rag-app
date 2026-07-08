#!/usr/bin/env python3
"""One-off maintenance: remove duplicate rows from the LanceDB `chunks` table.

Older ingest runs re-appended the whole corpus because the resumability check
(`_existing_hashes`) silently returned an empty set when pandas/pylance were absent,
so many chunks landed in the table 2-4 times. That bug is now fixed in
`backend.app.ingest`; this script repairs the data already written.

It keeps the first row per chunk `id` (all duplicates are exact copies — same text
and vector) and rebuilds the table in place, then recreates the ANN index.

The rewrite goes through a temporary backup table so the original is only dropped
once the deduplicated copy exists on disk.

Usage:
    uv run python scripts/dedupe_chunks.py --dry-run   # report only, no changes
    uv run python scripts/dedupe_chunks.py             # perform the dedupe
"""
from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

import lancedb
import pyarrow.compute as pc

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))  # repo root, for `backend` imports

from backend.app.config import get_settings  # noqa: E402
from backend.app.logging_config import setup_logging  # noqa: E402

logger = logging.getLogger("backend.dedupe")

_INDEX_MIN_ROWS = 1024  # matches ingest: brute force is fine below this


def _first_occurrence_mask(ids: list[str]) -> list[bool]:
    """True for the first time each id is seen, False for later duplicates."""
    seen: set[str] = set()
    keep = [False] * len(ids)
    for i, cid in enumerate(ids):
        if cid not in seen:
            seen.add(cid)
            keep[i] = True
    return keep


def dedupe(dry_run: bool) -> None:
    s = get_settings()
    db = lancedb.connect(str(s.lancedb_path_abs))
    if s.lancedb_table not in db.table_names():
        raise RuntimeError(f"Table {s.lancedb_table!r} not found at {s.lancedb_path_abs}")

    tbl = db.open_table(s.lancedb_table)
    total = tbl.count_rows()

    # Read the full table (Arrow keeps it off the Python heap; vectors ~2.3 GB here).
    data = tbl.to_arrow()
    ids = data.column("id").to_pylist()
    keep = _first_occurrence_mask(ids)
    n_keep = sum(keep)
    n_drop = total - n_keep
    logger.info(
        "Table %r: %d rows, %d distinct chunk ids, %d duplicate rows to drop.",
        s.lancedb_table,
        total,
        n_keep,
        n_drop,
    )
    if n_drop == 0:
        logger.info("No duplicates found; nothing to do.")
        return
    if dry_run:
        logger.info("Dry run: no changes written. Re-run without --dry-run to apply.")
        return

    deduped = data.filter(pc.array(keep) if hasattr(pc, "array") else keep)
    assert deduped.num_rows == n_keep, "filtered row count mismatch"

    # Stage the deduplicated data in a backup table first, so the original is only
    # dropped once a clean copy exists on disk.
    backup = f"{s.lancedb_table}_dedup_backup"
    if backup in db.table_names():
        db.drop_table(backup)
    logger.info("Writing %d deduplicated rows to backup table %r...", n_keep, backup)
    db.create_table(backup, data=deduped)

    logger.info("Dropping original table %r and recreating it from the clean data...", s.lancedb_table)
    db.drop_table(s.lancedb_table)
    new_tbl = db.create_table(s.lancedb_table, data=deduped)

    got = new_tbl.count_rows()
    if got != n_keep:
        raise RuntimeError(
            f"Recreated table has {got} rows, expected {n_keep}. Backup kept at {backup!r}."
        )

    if got >= _INDEX_MIN_ROWS:
        logger.info("Rebuilding ANN index over %d chunks...", got)
        new_tbl.create_index(metric="cosine", vector_column_name="vector", replace=True)

    db.drop_table(backup)
    logger.info("Done. %r now has %d rows (was %d).", s.lancedb_table, got, total)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dry-run", action="store_true", help="report duplicates without modifying the table")
    args = ap.parse_args()
    setup_logging(get_settings().log_level)
    dedupe(dry_run=args.dry_run)


if __name__ == "__main__":
    main()
