"""Pydantic models shared across the API, retrieval, and agent layers."""

from __future__ import annotations

from pydantic import BaseModel, Field


class SearchRequest(BaseModel):
    query: str = Field(min_length=1)
    top_k: int | None = Field(default=None, ge=1, le=50)


class PaperHit(BaseModel):
    """A retrieved paper: card metadata plus its single best-matching chunk."""

    hash: str
    title: str
    authors: str
    year: str = ""
    doi: str = ""
    doi_url: str = ""
    citation: str = ""
    chunk_text: str
    score: float


class HighlightSpan(BaseModel):
    """Character offsets into a hit's `chunk_text` (Python str indices)."""

    start: int
    end: int


class Highlights(BaseModel):
    """Structured output of the highlighting agent.

    Each span must be an exact, verbatim substring copied from the passage.
    """

    spans: list[str] = Field(default_factory=list)
