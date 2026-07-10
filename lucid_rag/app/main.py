"""FastAPI app: health check + streaming RAG search.

Error handling: nothing is swallowed. Retrieval (embedding + vector search) runs
*before* the stream starts, so its failures surface as a real HTTP 500 (logged with a
traceback by the exception handler). Once the SSE stream has started we can no longer
change the HTTP status, so a mid-stream highlighting failure is logged with its full
traceback and surfaced to the client as an `error` event before the stream ends.
"""

from __future__ import annotations

import asyncio
import json
import logging
from contextlib import asynccontextmanager
from typing import TYPE_CHECKING, Any

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse

from lucid_rag.app.agent import highlight
from lucid_rag.app.config import get_settings
from lucid_rag.app.logging_config import setup_logging
from lucid_rag.app.retrieval import corpus_stats, search_papers
from lucid_rag.app.schemas import PaperHit, SearchRequest

if TYPE_CHECKING:
    from collections.abc import AsyncIterator

setup_logging(get_settings().log_level)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    # Corpus size doesn't change between requests, so scan LanceDB once at startup
    # and cache it on app.state instead of re-scanning on every /api/stats call. A
    # failed scan (e.g. missing table) is logged and cached as None; the route falls
    # back to a live scan so the same HTTP 500 semantics still surface per request.
    try:
        app.state.corpus_stats = await asyncio.to_thread(corpus_stats)
    except Exception:  # noqa: BLE001 - don't block startup; the route will retry + surface it
        logger.exception("Startup corpus_stats scan failed; will retry per request")
        app.state.corpus_stats = None
    yield


app = FastAPI(title="Corpus RAG Search", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origin_list,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Bound concurrent LLM calls to the gateway.
_HL_SEMAPHORE = asyncio.Semaphore(8)


@app.exception_handler(Exception)
async def _unhandled_exception(request: Request, exc: Exception) -> JSONResponse:
    """Log the full traceback and return a descriptive 500 (for non-streaming paths)."""
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={"detail": f"{type(exc).__name__}: {exc}"},
    )


def _sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


async def _highlight_stream(query: str, hits: list[PaperHit]) -> AsyncIterator[str]:
    # Emit the retrieved cards immediately.
    for h in hits:
        yield _sse("hit", h.model_dump())

    if not hits:
        yield _sse("done", {"count": 0})
        return

    # Highlight every passage independently; each event is keyed by its chunk id so
    # the client can target the right passage within a paper's card.
    chunks = [c for h in hits for c in h.chunks]

    async def _one(chunk_id: str, text: str) -> tuple[str, list[dict[str, Any]]]:
        async with _HL_SEMAPHORE:
            spans = await highlight(query, text)
        return chunk_id, [s.model_dump() for s in spans]

    tasks = [asyncio.create_task(_one(c.id, c.text)) for c in chunks]
    try:
        for coro in asyncio.as_completed(tasks):
            cid, spans = await coro
            yield _sse("highlight", {"id": cid, "spans": spans})
    except Exception as e:  # noqa: BLE001 - surface + log; the HTTP status is already sent
        logger.exception("Highlighting failed for query=%r", query[:100])
        for t in tasks:
            t.cancel()
        yield _sse("error", {"message": f"{type(e).__name__}: {e}"})
        return

    yield _sse("done", {"count": len(hits)})


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/stats")
async def stats(request: Request) -> dict[str, int]:
    # Return the value cached at startup. If the startup scan failed (cached as None),
    # retry the blocking scan off the event loop; a missing table then propagates as an
    # HTTP 500, same as retrieval.
    cached: dict[str, int] | None = request.app.state.corpus_stats
    if cached is None:
        cached = await asyncio.to_thread(corpus_stats)
        request.app.state.corpus_stats = cached
    return cached


@app.post("/api/search")
async def search(req: SearchRequest) -> StreamingResponse:
    # Retrieval first: any failure here propagates to the exception handler as an HTTP
    # error, rather than being hidden inside the stream.
    hits = await asyncio.to_thread(search_papers, req.query, req.top_k)
    logger.info("search query=%r -> %d hits", req.query[:100], len(hits))
    return StreamingResponse(
        _highlight_stream(req.query, hits),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
