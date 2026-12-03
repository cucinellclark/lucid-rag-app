"""FastAPI app: health check + documents catalog + static file serving.

In production the built frontend (frontend/dist/) is served by this app
so that only a single process (uvicorn) is needed.
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any
from urllib.parse import unquote

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import Response as StarletteResponse

from lucid_rag.app.cellpainting import close_db as close_cellpainting_db
from lucid_rag.app.cellpainting import router as cellpainting_router
from lucid_rag.app.chat import router as chat_router
from lucid_rag.app.config import get_settings
from lucid_rag.app.expression import close_db as close_expression_db
from lucid_rag.app.expression import router as expression_router
from lucid_rag.app.logging_config import setup_logging
from lucid_rag.app.mutations import router as mutations_router
from lucid_rag.app.pathway import close_db as close_pathway_db
from lucid_rag.app.pathway import router as pathway_router
from lucid_rag.app.proxy import router as proxy_router
from lucid_rag.app.scrna import close_db as close_scrna_db
from lucid_rag.app.scrna import router as scrna_router

setup_logging(get_settings().log_level)
logger = logging.getLogger(__name__)

app = FastAPI(title="LUCID Knowledge Base")

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origin_list,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Security middleware: block path-traversal attempts before they reach any
# route handler or static-file mount.
# ---------------------------------------------------------------------------
class PathTraversalMiddleware(BaseHTTPMiddleware):
    """Reject requests whose URL path contains traversal sequences."""

    async def dispatch(self, request: Request, call_next):  # type: ignore[override]
        decoded_path = unquote(request.url.path)
        if ".." in decoded_path or decoded_path.startswith("//"):
            logger.warning(
                "Blocked path-traversal attempt: %s %s",
                request.method,
                request.url.path,
            )
            return StarletteResponse(
                content="Bad Request",
                status_code=400,
                media_type="text/plain",
            )
        return await call_next(request)


app.add_middleware(PathTraversalMiddleware)


@app.exception_handler(Exception)
async def _unhandled_exception(request: Request, exc: Exception) -> JSONResponse:
    """Log the full traceback and return a descriptive 500."""
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={"detail": "An internal error occurred."},
    )


@app.on_event("shutdown")
async def shutdown_event() -> None:
    await close_cellpainting_db()
    await close_scrna_db()
    await close_pathway_db()
    await close_expression_db()


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/documents")
async def get_documents() -> dict[str, Any]:
    """Return the documents catalog for the LUCID documents browser."""
    catalog_path = Path(__file__).parent / "documents_catalog.json"
    try:
        with open(catalog_path) as f:
            return json.load(f)
    except FileNotFoundError:
        logger.error("Documents catalog not found at %s", catalog_path)
        return {"categories": []}


# Hallmark pathway scores. Registered before the proxy so /api/expression/pathway
# is not forwarded upstream.
app.include_router(pathway_router)

# Chat agent (/api/chat). Registered before the proxy, as the other /api routers.
app.include_router(chat_router)

# Proxy RAGStack (/v1) and LLM gateway (/llm-api) — must be registered before
# the SPA catch-all so those paths are not swallowed by index.html.
app.include_router(proxy_router)

# Gene Explorer expression data API.
app.include_router(expression_router)

# RPE1 Experiment 4 single-cell contrasts. Registered before the SPA catch-all.
app.include_router(scrna_router)

# Four-experiment RPE1 DNA mutation counts. Registered before the SPA catch-all.
app.include_router(mutations_router)

# Cell Painting nucleus labels. Registered before the SPA catch-all.
app.include_router(cellpainting_router)


# ---------------------------------------------------------------------------
# Mount LUCID documents (HTML/PDF files served under /static)
# ---------------------------------------------------------------------------
static_path = Path(__file__).parent.parent.parent.parent / "lucid_documents"
if static_path.exists():
    app.mount("/static", StaticFiles(directory=str(static_path)), name="static")
    logger.info("Mounted static files from %s", static_path)
else:
    logger.warning("Static files directory not found at %s", static_path)

# ---------------------------------------------------------------------------
# Serve the built frontend SPA (frontend/dist/) in production.
# The frontend assets (JS/CSS/fonts) are served from /assets, and any
# unmatched route falls back to index.html for client-side routing.
# ---------------------------------------------------------------------------
REPO_ROOT = Path(__file__).parent.parent.parent
FRONTEND_DIST = REPO_ROOT / "frontend" / "dist"

if FRONTEND_DIST.exists():
    # Serve built assets (JS, CSS, fonts, etc.) at /assets
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount(
            "/assets",
            StaticFiles(directory=str(assets_dir)),
            name="frontend-assets",
        )

    @app.get("/config.json")
    async def serve_config() -> FileResponse:
        """Serve the runtime config file from the frontend build."""
        return FileResponse(FRONTEND_DIST / "config.json")

    @app.get("/favicon.svg")
    async def serve_favicon() -> FileResponse:
        return FileResponse(FRONTEND_DIST / "favicon.svg")

    @app.get("/ldkb.png")
    async def serve_ldkb_icon() -> FileResponse:
        return FileResponse(FRONTEND_DIST / "ldkb.png")

    @app.get("/ldkb_network.png")
    async def serve_ldkb_network_icon() -> FileResponse:
        return FileResponse(FRONTEND_DIST / "ldkb_network.png")

    @app.get("/icons.svg")
    async def serve_icons() -> FileResponse:
        return FileResponse(FRONTEND_DIST / "icons.svg")

    # -----------------------------------------------------------------------
    # Serve the Open Problems knowledge graph (self-contained HTML page)
    # -----------------------------------------------------------------------
    GRAPH_HTML = REPO_ROOT / "graph" / "index.html"

    if GRAPH_HTML.exists():

        @app.get("/graph")
        async def serve_graph() -> FileResponse:
            """Serve the Open Problems interactive knowledge graph."""
            return FileResponse(GRAPH_HTML, media_type="text/html")

        logger.info("Serving knowledge graph from %s", GRAPH_HTML)
    else:
        logger.info("Knowledge graph not found at %s", GRAPH_HTML)

    _FRONTEND_RESOLVED = FRONTEND_DIST.resolve()

    @app.get("/{full_path:path}")
    async def serve_spa(request: Request, full_path: str) -> FileResponse:
        """Catch-all: serve index.html for any route not matched above.

        This enables client-side routing (React Router) — requests to
        /library, /chat, etc. all receive index.html and the JS router
        takes over from there.
        """
        # Strip leading slashes so pathlib cannot interpret the segment as
        # an absolute path (Path("/a") / "/etc/passwd" == Path("/etc/passwd")).
        safe_path = full_path.lstrip("/")

        if safe_path:
            file_path = (FRONTEND_DIST / safe_path).resolve()
            # Ensure the resolved path is still inside the frontend dist dir
            try:
                file_path.relative_to(_FRONTEND_RESOLVED)
            except ValueError:
                logger.warning(
                    "Blocked directory escape attempt: %s -> %s",
                    full_path,
                    file_path,
                )
                return JSONResponse(
                    status_code=403,
                    content={"detail": "Access denied"},
                )
            if file_path.is_file():
                return FileResponse(file_path)

        # Otherwise fall back to index.html for SPA routing
        return FileResponse(FRONTEND_DIST / "index.html")

    logger.info("Serving frontend SPA from %s", FRONTEND_DIST)
else:
    logger.info(
        "Frontend dist not found at %s — run 'npm run build' in frontend/, "
        "or use the Vite dev server for development.",
        FRONTEND_DIST,
    )
