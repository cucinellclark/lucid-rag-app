"""Query embedding + LanceDB vector search, grouped from chunks to papers."""

from __future__ import annotations

import logging
from functools import lru_cache

import lancedb

from .config import get_settings
from .embeddings import embed_query
from .schemas import ChunkHit, PaperHit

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


def _similarity(distance: float) -> float:
    return round(1.0 - float(distance), 4)  # cosine distance -> similarity


def search_papers(query: str, top_k_papers: int | None = None) -> list[PaperHit]:
    """Retrieve matching papers, each carrying its best passages, ranked by similarity."""
    s = get_settings()
    k_papers = top_k_papers or s.search_top_k_papers
    max_chunks = s.search_max_chunks_per_paper

    qv = embed_query(query)
    rows = _table().search(qv).metric("cosine").limit(s.search_top_k_chunks).to_list()
    logger.debug("Query %r matched %d chunks", query[:80], len(rows))

    # Group every matching chunk under its paper (keyed by hash).
    grouped: dict[str, list[dict]] = {}
    for r in rows:
        grouped.setdefault(r["hash"], []).append(r)

    # Rank papers by their single best (lowest-distance) chunk.
    papers = sorted(grouped.values(), key=lambda g: min(r["_distance"] for r in g))[:k_papers]

    hits: list[PaperHit] = []
    for group in papers:
        ranked = sorted(group, key=lambda r: r["_distance"])
        if max_chunks > 0:
            ranked = ranked[:max_chunks]
        best = ranked[0]
        hits.append(
            PaperHit(
                hash=best["hash"],
                title=best.get("title", ""),
                authors=best.get("authors", ""),
                year=best.get("year", ""),
                doi=best.get("doi", ""),
                doi_url=best.get("doi_url", ""),
                citation=best.get("citation", ""),
                score=_similarity(best["_distance"]),
                chunks=[
                    ChunkHit(
                        id=r.get("id") or f"{r['hash']}:{r.get('chunk_index', 0)}",
                        chunk_index=int(r.get("chunk_index", 0)),
                        text=r["text"],
                        score=_similarity(r["_distance"]),
                    )
                    for r in ranked
                ],
            )
        )
    return hits
