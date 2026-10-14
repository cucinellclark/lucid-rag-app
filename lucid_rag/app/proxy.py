"""Reverse proxies for RAGStack (/v1) and the LLM gateway (/llm-api).

The browser only talks to this FastAPI app over HTTPS; upstream coconut
endpoints are reached server-side over HTTP with credentials injected here.
"""

from __future__ import annotations

import logging
from typing import AsyncIterator
from urllib.parse import urljoin

import httpx
from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse, StreamingResponse

from lucid_rag.app.config import get_settings

logger = logging.getLogger(__name__)

router = APIRouter()

# Headers that must not be forwarded (request or response).
_HOP_BY_HOP = frozenset(
    {
        "connection",
        "keep-alive",
        "proxy-authenticate",
        "proxy-authorization",
        "te",
        "trailers",
        "transfer-encoding",
        "upgrade",
        "host",
        "content-length",
    }
)


def _filter_request_headers(headers: dict[str, str]) -> dict[str, str]:
    return {k: v for k, v in headers.items() if k.lower() not in _HOP_BY_HOP}


def _filter_response_headers(headers: httpx.Headers) -> dict[str, str]:
    return {k: v for k, v in headers.items() if k.lower() not in _HOP_BY_HOP}


def _join_base(base: str, path: str) -> str:
    """Join base URL and path, preserving the base path prefix."""
    base = base.rstrip("/") + "/"
    return urljoin(base, path.lstrip("/"))


async def _proxy(
    request: Request,
    upstream_base: str,
    path: str,
    *,
    extra_headers: dict[str, str] | None = None,
) -> Response:
    if not upstream_base:
        return JSONResponse(
            status_code=503,
            content={"detail": "Upstream service is not configured."},
        )

    url = _join_base(upstream_base, path)
    if request.url.query:
        url = f"{url}?{request.url.query}"

    body = await request.body()
    headers = _filter_request_headers(dict(request.headers))
    if extra_headers:
        headers.update(extra_headers)

    client = httpx.AsyncClient(timeout=httpx.Timeout(300.0, connect=30.0))
    try:
        upstream = await client.send(
            client.build_request(
                request.method,
                url,
                headers=headers,
                content=body if body else None,
            ),
            stream=True,
        )
    except httpx.RequestError as exc:
        await client.aclose()
        logger.error("Upstream request failed (%s %s): %s", request.method, url, exc)
        return JSONResponse(
            status_code=502,
            content={"detail": "Upstream service unavailable."},
        )

    async def stream() -> AsyncIterator[bytes]:
        try:
            async for chunk in upstream.aiter_raw():
                yield chunk
        finally:
            await upstream.aclose()
            await client.aclose()

    return StreamingResponse(
        stream(),
        status_code=upstream.status_code,
        headers=_filter_response_headers(upstream.headers),
    )


@router.api_route("/v1/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"])
async def proxy_ragstack(request: Request, path: str) -> Response:
    """Proxy /v1/* → RAGSTACK_BASE_URL/v1/*, injecting the API key."""
    settings = get_settings()
    extra: dict[str, str] = {}
    if settings.ragstack_api_key:
        extra["X-API-Key"] = settings.ragstack_api_key
    return await _proxy(
        request,
        settings.ragstack_base_url,
        f"v1/{path}",
        extra_headers=extra,
    )


@router.api_route(
    "/llm-api/{path:path}",
    methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
)
async def proxy_llm(request: Request, path: str) -> Response:
    """Proxy /llm-api/* → LLM_GATEWAY_URL/*."""
    settings = get_settings()
    return await _proxy(request, settings.llm_gateway_url, path)
