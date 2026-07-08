#!/usr/bin/env python3
"""One-off repair: fix DOIs that were over-captured from markdown links.

The resolver's DOI regex used to include square brackets, so a DOI written inline as
a markdown link — `[10.x/y](https://doi.org/10.x/y)` — was captured as
`10.x/y](https://doi.org/10.x/y`, dragging the trailing URL into the DOI. That regex
is now fixed in `resolve_references.py`; this script repairs the ~2.5k rows already
written to `references.csv` and the ingested LanceDB `chunks` table.

For each affected row it:
  1. Re-extracts the clean DOI with the fixed regex, and rebuilds `source_url`.
  2. Re-queries Crossref by the clean DOI to backfill the missing citation and the
     authoritative title / authors / year (same as the resolver's own step 4).
Then it rewrites `references.csv` (atomically, keeping a .bak) and updates the matching
columns for those papers in the LanceDB table.

Usage:
    uv run python scripts/repair_dois.py --dry-run       # report only
    uv run python scripts/repair_dois.py --no-crossref   # fix DOIs/URLs, skip citations
    uv run python scripts/repair_dois.py                 # full repair (CSV + table)
"""
from __future__ import annotations

import argparse
import asyncio
import csv
import logging
import os
import sys
from pathlib import Path
from urllib.parse import quote

import httpx
import lancedb
import pyarrow as pa
from pydantic_settings import BaseSettings, SettingsConfigDict

sys.path.insert(0, str(Path(__file__).resolve().parent))  # scripts/, for resolve_references
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))  # repo root, for backend

import resolve_references as rr  # noqa: E402
from backend.app.config import get_settings  # noqa: E402
from backend.app.ingest import doi_url as build_doi_url  # noqa: E402
from backend.app.logging_config import setup_logging  # noqa: E402

csv.field_size_limit(sys.maxsize)
logger = logging.getLogger("backend.repair_dois")

_CROSSREF_CONCURRENCY = 8
_TABLE_COLS = ("doi", "doi_url", "citation", "title", "authors", "year")


class _Mailto(BaseSettings):
    """Just the Crossref mailto from the shared .env (no firecrawl key required)."""

    model_config = SettingsConfigDict(env_file=str(rr.DEFAULT_ENV), extra="ignore")
    crossref_mailto: str = ""


def _clean_source_url(current: str, clean_doi: str) -> str:
    """Repair a mangled landing-page URL; leave a genuine one untouched."""
    if not current or "](" in current or "doi.org/" in current:
        return f"https://doi.org/{clean_doi}"
    return current


def compute_repairs(rows: list[dict]) -> dict[str, dict]:
    """Map hash -> repaired field values for every row whose DOI changes."""
    repairs: dict[str, dict] = {}
    for r in rows:
        cur = (r.get("doi") or "").strip()
        clean = rr.extract_doi(cur)  # fixed regex + clean_doi
        if clean and clean != cur:
            repairs[r["hash"]] = {
                "doi": clean,
                "source_url": _clean_source_url((r.get("source_url") or "").strip(), clean),
            }
        elif not clean and "](" in cur:
            # Mangled beyond recovery (e.g. "10.5772/" with no article suffix): blank the
            # DOI so no broken link is shown, rather than leaving the garbage value.
            repairs[r["hash"]] = {"doi": "", "source_url": ""}
    return repairs


async def _fetch_work(client: httpx.AsyncClient, doi: str, mailto: str):
    """Crossref work for a DOI, with a small backoff on rate limiting."""
    url = rr.CROSSREF_WORK_URL.format(doi=quote(doi, safe=""))
    for attempt in range(4):
        try:
            resp = await client.get(url, headers=rr.crossref_headers(mailto))
        except httpx.HTTPError:
            return None
        if resp.status_code == 200:
            msg = resp.json().get("message")
            return rr.CrossrefWork.model_validate(msg) if msg else None
        if resp.status_code == 429:
            await asyncio.sleep(2 * (attempt + 1))
            continue
        return None  # 404 and friends: no citation available
    return None


async def backfill_crossref(repairs: dict[str, dict], mailto: str) -> int:
    """Populate citation/title/authors/year in `repairs` from Crossref. Returns #resolved."""
    sem = asyncio.Semaphore(_CROSSREF_CONCURRENCY)
    resolved = 0
    async with httpx.AsyncClient(timeout=30.0) as client:

        async def one(h: str, rep: dict) -> None:
            nonlocal resolved
            if not rep["doi"]:  # unrecoverable DOI blanked out; nothing to look up
                return
            async with sem:
                work = await _fetch_work(client, rep["doi"], mailto)
            if not work:
                return
            rep["citation"] = rr.format_citation(work)
            if work.main_title:
                rep["title"] = work.main_title
            names = rr.crossref_authors(work)
            if names:
                rep["authors"] = names
            if work.year:
                rep["year"] = work.year
            resolved += 1

        tasks = [one(h, rep) for h, rep in repairs.items()]
        done = 0
        for coro in asyncio.as_completed(tasks):
            await coro
            done += 1
            if done % 250 == 0:
                logger.info("Crossref: %d/%d done (%d resolved)", done, len(tasks), resolved)
    return resolved


def write_csv(path: Path, rows: list[dict], repairs: dict[str, dict]) -> None:
    """Apply repairs to `rows` and rewrite the CSV atomically (keeps a .bak)."""
    fields = rr.Row.field_names()
    for r in rows:
        rep = repairs.get(r["hash"])
        if not rep:
            continue
        r["doi"] = rep["doi"]
        r["source_url"] = rep["source_url"]
        if rep.get("citation"):
            r["citation"] = rep["citation"]
            r["citation_source"] = "crossref"
        if rep.get("title"):
            r["title"] = rep["title"]
        if rep.get("authors"):
            r["authors"] = rep["authors"]
        if rep.get("year"):
            r["year"] = rep["year"]
        if rep.get("title") or rep.get("authors"):
            r["metadata_source"] = "crossref"

    backup = path.with_suffix(path.suffix + ".bak")
    if not backup.exists():
        backup.write_bytes(path.read_bytes())
        logger.info("Wrote backup %s", backup.name)

    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        for r in rows:
            writer.writerow({k: r.get(k, "") for k in fields})
    os.replace(tmp, path)
    logger.info("Rewrote %s (%d rows)", path.name, len(rows))


def repair_table(repairs: dict[str, dict]) -> None:
    """Update doi/doi_url/citation/title/authors/year for repaired papers in LanceDB."""
    s = get_settings()
    db = lancedb.connect(str(s.lancedb_path_abs))
    if s.lancedb_table not in db.table_names():
        logger.warning("Table %r not found; skipping table repair.", s.lancedb_table)
        return

    tbl = db.open_table(s.lancedb_table)
    data = tbl.to_arrow()
    cols = {name: data.column(name).to_pylist() for name in ("hash", *_TABLE_COLS)}

    touched = 0
    for i, h in enumerate(cols["hash"]):
        rep = repairs.get(h)
        if not rep:
            continue
        touched += 1
        cols["doi"][i] = rep["doi"]
        cols["doi_url"][i] = build_doi_url(rep["source_url"], rep["doi"])
        if rep.get("citation"):
            cols["citation"][i] = rep["citation"]
        if rep.get("title"):
            cols["title"][i] = rep["title"]
        if rep.get("authors"):
            cols["authors"][i] = rep["authors"]
        if rep.get("year"):
            cols["year"][i] = rep["year"]

    for name in _TABLE_COLS:
        data = data.set_column(data.schema.get_field_index(name), name, pa.array(cols[name]))

    backup = f"{s.lancedb_table}_repair_backup"
    if backup in db.table_names():
        db.drop_table(backup)
    db.create_table(backup, data=data)
    db.drop_table(s.lancedb_table)
    new_tbl = db.create_table(s.lancedb_table, data=data)
    if new_tbl.count_rows() >= 1024:
        logger.info("Rebuilding ANN index...")
        new_tbl.create_index(metric="cosine", vector_column_name="vector", replace=True)
    db.drop_table(backup)
    logger.info("Updated %d chunk rows across %d repaired papers.", touched, len(repairs))


async def main_async(args: argparse.Namespace) -> None:
    csv_path = rr.DEFAULT_CSV
    with open(csv_path, encoding="utf-8", errors="replace", newline="") as f:
        rows = list(csv.DictReader(f))

    repairs = compute_repairs(rows)
    logger.info("%d of %d rows have a DOI to repair.", len(repairs), len(rows))
    if not repairs:
        return
    if args.limit:
        repairs = dict(list(repairs.items())[: args.limit])
        logger.info("Limited to %d rows for this run.", len(repairs))

    if args.dry_run:
        sample = list(repairs.items())[:5]
        for h, rep in sample:
            logger.info("  %s: %s", h[:10], rep["doi"])
        logger.info("Dry run: no changes written.")
        return

    if not args.no_crossref:
        mailto = _Mailto().crossref_mailto
        logger.info("Backfilling citations via Crossref (mailto=%s)...", mailto or "anonymous")
        resolved = await backfill_crossref(repairs, mailto)
        logger.info("Crossref resolved %d/%d DOIs.", resolved, len(repairs))

    write_csv(csv_path, rows, repairs)
    if not args.skip_table:
        repair_table(repairs)
    logger.info("Done.")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dry-run", action="store_true", help="report what would change, write nothing")
    ap.add_argument("--no-crossref", action="store_true", help="fix DOIs/URLs but skip citation backfill")
    ap.add_argument("--skip-table", action="store_true", help="repair the CSV only, not the LanceDB table")
    ap.add_argument("--limit", type=int, default=None, help="repair at most N rows (debugging)")
    args = ap.parse_args()
    setup_logging(get_settings().log_level)
    asyncio.run(main_async(args))


if __name__ == "__main__":
    main()
