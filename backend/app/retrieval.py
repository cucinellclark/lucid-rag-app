"""Query embedding + LanceDB vector search, grouped from chunks to papers."""

from __future__ import annotations

import logging
from functools import lru_cache

import lancedb

from .config import get_settings
from .embeddings import embed_query
from .schemas import PaperHit

logger = logging.getLogger(__name__)


@lru_cache
def _table():
    s = get_settings()
    db = lancedb.connect(str(s.lancedb_path_abs))
    if s.lancedb_table not in db.table_names():
        raise RuntimeError(
            f"LanceDB table '{s.lancedb_table}' not found at {s.lancedb_path_abs}. "
            f"Run: uv run python -m backend.app.ingest"
        )
    logger.debug("Opened LanceDB table '%s' at %s", s.lancedb_table, s.lancedb_path_abs)
    return db.open_table(s.lancedb_table)


def search_papers(query: str, top_k_papers: int | None = None) -> list[PaperHit]:
    """Retrieve the best-matching chunk per paper, ranked by cosine similarity."""
    s = get_settings()
    k_papers = top_k_papers or s.search_top_k_papers

    qv = embed_query(query)
    rows = _table().search(qv).metric("cosine").limit(s.search_top_k_chunks).to_list()
    logger.debug("Query %r matched %d chunks", query[:80], len(rows))

    # Keep the single best (lowest-distance) chunk per paper.
    best: dict[str, dict] = {}
    for r in rows:
        h = r["hash"]
        if h not in best or r["_distance"] < best[h]["_distance"]:
            best[h] = r

    papers = sorted(best.values(), key=lambda r: r["_distance"])[:k_papers]
    return [
        PaperHit(
            hash=r["hash"],
            title=r.get("title", ""),
            authors=r.get("authors", ""),
            year=r.get("year", ""),
            doi=r.get("doi", ""),
            doi_url=r.get("doi_url", ""),
            citation=r.get("citation", ""),
            chunk_text=r["text"],
            score=round(1.0 - float(r["_distance"]), 4),  # cosine distance -> similarity
        )
        for r in papers
    ]
