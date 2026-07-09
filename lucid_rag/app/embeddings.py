"""Embeddings via an OpenAI-compatible gateway (EMBEDDINGS_* settings).

Connection-level retries are delegated to httpx's transport (`retries=`), not a
hand-rolled backoff loop. Errors are not swallowed — they propagate to the caller.
"""

from __future__ import annotations

import logging
from functools import lru_cache

import httpx
from openai import OpenAI

from lucid_rag.app.config import get_settings

logger = logging.getLogger(__name__)


@lru_cache
def _client() -> OpenAI:
    s = get_settings()
    logger.debug(
        "Embeddings client base_url=%s model=%s",
        s.embeddings_base_url,
        s.embeddings_model,
    )
    http_client = httpx.Client(transport=httpx.HTTPTransport(retries=3), timeout=60.0)
    return OpenAI(
        base_url=s.embeddings_base_url,
        api_key=s.embeddings_api_key or "not-set",
        http_client=http_client,
    )


def embed_texts(texts: list[str]) -> list[list[float]]:
    s = get_settings()
    resp = _client().embeddings.create(model=s.embeddings_model, input=texts)
    return [d.embedding for d in resp.data]


def embed_query(text: str) -> list[float]:
    return embed_texts([text])[0]
