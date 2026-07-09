"""Pydantic models shared across the API, retrieval, and agent layers."""

from __future__ import annotations

from pydantic import BaseModel, Field


class SearchRequest(BaseModel):
    query: str = Field(min_length=1)
    top_k: int | None = Field(default=None, ge=1, le=50)


class ChunkHit(BaseModel):
    """A single matching passage within a paper."""

    id: str  # unique chunk id, e.g. "<hash>:<chunk_index>"
    chunk_index: int
    text: str
    score: float


class PaperHit(BaseModel):
    """A retrieved paper: card metadata plus its matching passages (best first)."""

    hash: str
    title: str
    authors: str
    year: str = ""
    doi: str = ""
    doi_url: str = ""
    citation: str = ""
    score: float  # the paper's best passage score; used to rank papers
    chunks: list[ChunkHit]


class HighlightSpan(BaseModel):
    """Character offsets into a chunk's `text` (Python str indices)."""

    start: int
    end: int


class Highlights(BaseModel):
    """Structured output of the highlighting agent.

    Each span must be an exact, verbatim substring copied from the passage.
    """

    spans: list[str] = Field(default_factory=list)
