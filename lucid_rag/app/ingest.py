"""Build the LanceDB `chunks` table from references.csv joined to one or more corpora.

Only rows with ``status == "ok"`` are indexed (these have a resolved title + DOI).
The run is resumable: hashes already present in the table are skipped, so re-running
picks up newly-resolved documents as the CSV grows.

Each corpus is a (directory, extension) pair; a document's file is resolved as
``{dir}/{hash}{ext}``. With no ``--corpus-dir`` flag the single ``.mmd`` corpus from
settings is used. When the same hash exists in more than one corpus it is indexed
once, preferring the ``.mmd`` source (higher quality).

Usage:
    uv run python -m lucid_rag.app.ingest --limit 50 --rebuild
    uv run python -m lucid_rag.app.ingest            # full, incremental, .mmd only
    uv run python -m lucid_rag.app.ingest \\
        --corpus-dir corpus/all_markdown:.mmd --corpus-dir corpus/TXT:.txt
"""

from __future__ import annotations

import argparse
import csv
import logging
import sys
import time
from pathlib import Path
from typing import TYPE_CHECKING, Any

import lancedb
from tqdm import tqdm
from tqdm.contrib.logging import logging_redirect_tqdm

if TYPE_CHECKING:
    from collections.abc import Callable, Iterator

from lucid_rag.app.chunking import chunk_document, clean_mmd, clean_text
from lucid_rag.app.config import REPO_ROOT, get_settings
from lucid_rag.app.embeddings import embed_texts
from lucid_rag.app.logging_config import setup_logging

logger = logging.getLogger(__name__)

# The CSV embeds OCR replacement chars; allow oversized fields.
csv.field_size_limit(sys.maxsize)


def doi_url(source_url: str, doi: str) -> str:
    """Prefer the resolver's landing-page URL; fall back to doi.org."""
    if source_url:
        return source_url
    if doi:
        return f"https://doi.org/{doi}"
    return ""


def _parse_corpus_spec(spec: str) -> tuple[Path, str]:
    """Parse a ``--corpus-dir`` value of the form ``SRC:EXT`` into ``(dir, ext)``.

    Splits on the last colon so SRC may itself contain one. EXT is normalized to
    keep a leading dot; SRC resolves against the repo root unless absolute.
    """
    src, sep, ext = spec.rpartition(":")
    src, ext = src.strip(), ext.strip()
    if not sep or not src or not ext:
        raise argparse.ArgumentTypeError(
            f"--corpus-dir expects SRC:EXT (e.g. corpus/TXT:.txt), got {spec!r}"
        )
    if not ext.startswith("."):
        ext = "." + ext
    path = Path(src)
    if not path.is_absolute():
        path = REPO_ROOT / path
    return path, ext


def _clean_for(ext: str) -> Callable[[str], str]:
    """Cleaner for a given extension: Mathpix cleanup for `.mmd`, else raw-text."""
    return clean_mmd if ext == ".mmd" else clean_text


def _existing_hashes(tbl: lancedb.table.Table) -> set[str]:
    """Hashes already indexed, so an incremental run can skip them.

    Reads only the ``hash`` column as Arrow, which needs neither pandas nor pylance.
    A read failure is raised, not swallowed: silently returning an empty set would
    make the run re-append the entire corpus and duplicate every chunk.
    """
    n = tbl.count_rows()
    if n == 0:
        return set()
    arrow = tbl.search().select(["hash"]).limit(n).to_arrow()
    return set(arrow.column("hash").to_pylist())


def _iter_ok_rows(csv_path: Path) -> Iterator[dict[str, Any]]:
    with open(csv_path, encoding="utf-8", errors="replace", newline="") as f:
        for row in csv.DictReader(f):
            if (row.get("status") or "").strip() == "ok":
                yield row


def ingest(
    limit: int | None,
    rebuild: bool,
    batch_size: int,
    corpora: list[tuple[Path, str]] | None = None,
) -> None:
    s = get_settings()
    # Default to the single .mmd corpus from settings (backward compatible).
    if not corpora:
        corpora = [(s.corpus_dir_abs, ".mmd")]
    # Resolve each hash against .mmd first, so a hash present in several corpora is
    # indexed once from its highest-quality source.
    ordered = sorted(corpora, key=lambda c: c[1] != ".mmd")
    logger.info(
        "Corpora (in preference order): %s",
        ", ".join(f"{d}/*{e}" for d, e in ordered),
    )
    db = lancedb.connect(str(s.lancedb_path_abs))

    if rebuild and s.lancedb_table in db.table_names():
        db.drop_table(s.lancedb_table)

    tbl = (
        db.open_table(s.lancedb_table) if s.lancedb_table in db.table_names() else None
    )
    existing = _existing_hashes(tbl) if tbl is not None else set()

    # First pass: collect the rows we'll process, so progress has a denominator.
    ok_rows = list(_iter_ok_rows(s.references_csv_abs))
    new_rows = [
        r
        for r in ok_rows
        if (r.get("hash") or "").strip() and (r["hash"].strip() not in existing)
    ]
    already = len(ok_rows) - len(new_rows)
    if limit is not None:
        new_rows = new_rows[:limit]
    total = len(new_rows)
    logger.info(
        "Corpus: %d ok rows, %d already indexed, %d to process%s (batch size=%d).",
        len(ok_rows),
        already,
        total,
        f" (limited to {limit})" if limit is not None else "",
        batch_size,
    )

    pending: list[dict[str, Any]] = []
    docs_done = docs_skipped = chunks_written = batches = 0
    start = time.perf_counter()

    def flush_batches(force: bool = False) -> None:
        """Embed + write `pending` in strict `batch_size` requests.

        Sends full batches only, unless `force` (final flush) drains the remainder —
        so no embeddings request ever exceeds the endpoint's batch size, even when a
        single document produces more than `batch_size` chunks.
        """
        nonlocal tbl, chunks_written, batches
        while pending and (force or len(pending) >= batch_size):
            batch = pending[:batch_size]
            del pending[:batch_size]

            t0 = time.perf_counter()
            vectors = embed_texts([r["text"] for r in batch])
            for r, v in zip(batch, vectors, strict=True):
                r["vector"] = v
            if tbl is None:
                tbl = db.create_table(s.lancedb_table, data=batch)
            else:
                tbl.add(batch)

            chunks_written += len(batch)
            batches += 1
            logger.debug(
                "batch %d: embedded %d texts in %.2fs (%d chunks written total)",
                batches,
                len(batch),
                time.perf_counter() - t0,
                chunks_written,
            )

    # A real progress bar; logging_redirect_tqdm keeps log lines from corrupting it.
    with logging_redirect_tqdm(loggers=[logging.getLogger("lucid_rag")]):
        bar = tqdm(new_rows, total=total, desc="Ingesting", unit="doc")
        for row in bar:
            h = row["hash"].strip()
            resolved: tuple[Path, str] | None = None
            for cdir, ext in ordered:
                candidate = cdir / f"{h}{ext}"
                if candidate.exists():
                    resolved = (candidate, ext)
                    break
            if resolved is None:
                logger.warning("no corpus file for hash %s (skipping)", h)
                docs_skipped += 1
                continue

            src_path, src_ext = resolved
            raw = src_path.read_text(encoding="utf-8", errors="replace")
            text = _clean_for(src_ext)(raw)
            chunks = chunk_document(
                text, chunk_tokens=s.chunk_tokens, chunk_overlap=s.chunk_overlap
            )
            if not chunks:
                logger.warning("no chunks produced for hash %s (skipping)", h)
                docs_skipped += 1
                continue

            url = doi_url(
                (row.get("source_url") or "").strip(), (row.get("doi") or "").strip()
            )
            for c in chunks:
                pending.append(
                    {
                        "id": f"{h}:{c['chunk_index']}",
                        "hash": h,
                        "chunk_index": c["chunk_index"],
                        "text": c["text"],
                        "title": (row.get("title") or "").strip(),
                        "authors": (row.get("authors") or "").strip(),
                        "year": (row.get("year") or "").strip(),
                        "doi": (row.get("doi") or "").strip(),
                        "doi_url": url,
                        "citation": (row.get("citation") or "").strip(),
                    }
                )
            docs_done += 1
            flush_batches()
            bar.set_postfix(
                chunks=chunks_written, batches=batches, skipped=docs_skipped
            )

        flush_batches(force=True)
        bar.set_postfix(chunks=chunks_written, batches=batches, skipped=docs_skipped)
        bar.close()

    # Build an ANN index once the table is large enough (brute force is fine below).
    # The index is an optimization, not required for correctness, so a failure here is
    # logged with its full traceback (not hidden) but does not discard the written data.
    if tbl is not None:
        n = tbl.count_rows()
        if n >= 1024:
            try:
                tbl.create_index(
                    metric="cosine", vector_column_name="vector", replace=True
                )
                logger.info("Built ANN index over %d chunks.", n)
            except Exception:
                logger.error(
                    "ANN index build failed; data is written but search will use brute "
                    "force until the index is rebuilt.",
                    exc_info=True,
                )

    logger.info(
        "Done in %.1fs. docs indexed=%d, skipped=%d, chunks written=%d, batches=%d.",
        time.perf_counter() - start,
        docs_done,
        docs_skipped,
        chunks_written,
        batches,
    )


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "--limit", type=int, default=None, help="max NEW documents to index"
    )
    ap.add_argument(
        "--rebuild", action="store_true", help="drop the table and start fresh"
    )
    ap.add_argument(
        "--batch-size",
        type=int,
        default=128,
        help="max texts per embeddings request (strictly enforced)",
    )
    ap.add_argument(
        "--corpus-dir",
        action="append",
        dest="corpora",
        metavar="SRC:EXT",
        type=_parse_corpus_spec,
        help="a corpus source dir and file extension, e.g. corpus/TXT:.txt; "
        "repeatable. Omit to use the single .mmd corpus from settings.",
    )
    args = ap.parse_args()
    setup_logging(get_settings().log_level)
    ingest(
        limit=args.limit,
        rebuild=args.rebuild,
        batch_size=args.batch_size,
        corpora=args.corpora,
    )


if __name__ == "__main__":
    main()
