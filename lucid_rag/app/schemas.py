"""Pydantic models for the highlighting agent."""

from __future__ import annotations

from pydantic import BaseModel, Field


class HighlightSpan(BaseModel):
    """Character offsets into a chunk's `text` (Python str indices)."""

    start: int
    end: int


class Highlights(BaseModel):
    """Structured output of the highlighting agent.

    Each span must be an exact, verbatim substring copied from the passage.
    """

    spans: list[str] = Field(default_factory=list)
