"""Query embedding + LanceDB vector search, grouped from chunks to papers."""

from __future__ import annotations

import logging
from functools import lru_cache

import lancedb
from pydantic import BaseModel, ConfigDict, Field

from lucid_rag.app.config import get_settings
from lucid_rag.app.embeddings import embed_query
from lucid_rag.app.schemas import ChunkHit, PaperHit

logger = logging.getLogger(__name__)


class _ChunkRow(BaseModel):
    """A single row from the LanceDB vector search, validated at the boundary.

    Parsing every raw dict into this model gives typed access downstream and asserts
    the table's schema contract in one place (a missing column fails loudly here rather
    than silently becoming an empty string). `extra="ignore"` drops the stored vector.
    """

    model_config = ConfigDict(extra="ignore")

    id: str
    hash: str
    chunk_index: int
    text: str
    title: str = ""
    authors: str = ""
    year: str = ""
    doi: str = ""
    doi_url: str = ""
    citation: str = ""
    distance: float = Field(alias="_distance")

    @property
    def similarity(self) -> float:
        return round(1.0 - self.distance, 4)  # cosine distance -> similarity


# Columns we read per hit: every stored column except the vector (unused after search),
# plus the computed `_distance`. Listing `_distance` explicitly is required — future
# LanceDB versions won't auto-include it when output columns are specified.
_ROW_COLUMNS = [
    "id",
    "hash",
    "chunk_index",
    "text",
    "title",
    "authors",
    "year",
    "doi",
    "doi_url",
    "citation",
    "_distance",
]


@lru_cache
def _table() -> lancedb.table.Table:
    s = get_settings()
    db = lancedb.connect(str(s.lancedb_path_abs))
    if s.lancedb_table not in db.table_names():
        raise RuntimeError(
            f"LanceDB table '{s.lancedb_table}' not found at {s.lancedb_path_abs}. "
            f"Run: uv run python -m lucid_rag.app.ingest"
        )
    logger.debug("Opened LanceDB table '%s' at %s", s.lancedb_table, s.lancedb_path_abs)
    return db.open_table(s.lancedb_table)


def search_papers(query: str, top_k_papers: int | None = None) -> list[PaperHit]:
    """Retrieve matching papers, each with its best passages, ranked by similarity."""
    s = get_settings()
    k_papers = top_k_papers or s.search_top_k_papers
    max_chunks = s.search_max_chunks_per_paper

    qv = embed_query(query)
    raw = (
        _table()
        .search(qv)
        .metric("cosine")
        .limit(s.search_top_k_chunks)
        .select(_ROW_COLUMNS)
        .to_list()
    )
    rows = [_ChunkRow.model_validate(r) for r in raw]
    logger.debug("Query %r matched %d chunks", query[:80], len(rows))

    # Group every matching chunk under its paper (keyed by hash).
    grouped: dict[str, list[_ChunkRow]] = {}
    for r in rows:
        grouped.setdefault(r.hash, []).append(r)

    # Rank papers by their single best (lowest-distance) chunk.
    papers = sorted(grouped.values(), key=lambda g: min(r.distance for r in g))[
        :k_papers
    ]

    hits: list[PaperHit] = []
    for group in papers:
        ranked = sorted(group, key=lambda r: r.distance)
        if max_chunks > 0:
            ranked = ranked[:max_chunks]
        best = ranked[0]
        hits.append(
            PaperHit(
                hash=best.hash,
                title=best.title,
                authors=best.authors,
                year=best.year,
                doi=best.doi,
                doi_url=best.doi_url,
                citation=best.citation,
                score=best.similarity,
                chunks=[
                    ChunkHit(
                        id=r.id,
                        chunk_index=r.chunk_index,
                        text=r.text,
                        score=r.similarity,
                    )
                    for r in ranked
                ],
            )
        )
    return hits


def corpus_stats() -> dict[str, int]:
    """Corpus size for the UI: distinct papers (by hash) and total chunks (rows).

    Uses the same table as the search path; a missing table raises the same
    RuntimeError from `_table()` that search does. The scan projects only the
    `hash` column (one row per chunk) to keep it cheap.
    """
    arrow = _table().search().select(["hash"]).to_arrow()
    hashes = arrow.column("hash").to_pylist()
    return {"papers": len(set(hashes)), "chunks": arrow.num_rows}
