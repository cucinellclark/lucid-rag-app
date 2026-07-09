"""The highlighting "agent": a small LLM that extracts the verbatim passage spans
most relevant to the query, via pydantic-ai against an OpenAI-compatible gateway.

Grounding guard: the model returns strings, and we keep only those that are exact
substrings of the chunk, converting them to character offsets. Anything the model
paraphrases or invents is silently dropped.
"""

from __future__ import annotations

import logging
from functools import lru_cache

import httpx
from pydantic_ai import Agent
from pydantic_ai.models.openai import OpenAIChatModel
from pydantic_ai.providers.openai import OpenAIProvider

from lucid_rag.app.config import get_settings
from lucid_rag.app.schemas import Highlights, HighlightSpan

logger = logging.getLogger(__name__)

_SYSTEM_PROMPT = (
    "You highlight the parts of a scientific-paper passage that are most relevant to "
    "the user's query. Return 0-3 spans, each an EXACT, verbatim substring copied "
    "character-for-character from the passage (do not paraphrase, fix typos, or merge "
    "distant sentences). Prefer the single most relevant sentence or clause. If "
    "nothing in the passage is relevant, return an empty list."
)


@lru_cache
def _agent() -> Agent[None, Highlights]:
    s = get_settings()
    # Connection-level retries via httpx's transport, not a hand-rolled loop.
    http_client = httpx.AsyncClient(
        transport=httpx.AsyncHTTPTransport(retries=3), timeout=60.0
    )
    provider = OpenAIProvider(
        base_url=s.llm_base_url,
        api_key=s.llm_api_key or "not-set",
        http_client=http_client,
    )
    model = OpenAIChatModel(s.llm_model, provider=provider)
    return Agent(model=model, output_type=Highlights, system_prompt=_SYSTEM_PROMPT)


def _to_offsets(text: str, spans: list[str]) -> list[HighlightSpan]:
    """Keep only verbatim spans; return merged, sorted character offsets.

    Non-verbatim spans (the model paraphrased instead of copying) are dropped as a
    grounding guard and logged at debug — this is deliberate filtering, not an error.
    """
    intervals: list[tuple[int, int]] = []
    for sp in spans:
        sp = sp.strip()
        if not sp:
            continue
        idx = text.find(sp)
        if idx == -1:
            logger.debug("Dropping non-verbatim highlight span: %r", sp[:80])
            continue
        intervals.append((idx, idx + len(sp)))

    intervals.sort()
    merged: list[tuple[int, int]] = []
    for start, end in intervals:
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], end))
        else:
            merged.append((start, end))
    return [HighlightSpan(start=s, end=e) for s, e in merged]


async def highlight(query: str, chunk_text: str) -> list[HighlightSpan]:
    """Return grounded highlight offsets for a chunk. Errors propagate to the caller."""
    prompt = f'Query: {query}\n\nPassage:\n"""\n{chunk_text}\n"""'
    result = await _agent().run(prompt)
    out = getattr(result, "output", None)
    if out is None:
        out = getattr(result, "data", None)
    spans = list(out.spans) if out is not None else []
    return _to_offsets(chunk_text, spans)
