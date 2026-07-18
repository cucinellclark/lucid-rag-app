"""FastAPI app: health check + documents catalog + static file serving.

In production the built frontend (frontend/dist/) is served by this app
so that only a single process (uvicorn) is needed.
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from lucid_rag.app.config import get_settings
from lucid_rag.app.logging_config import setup_logging

setup_logging(get_settings().log_level)
logger = logging.getLogger(__name__)

app = FastAPI(title="LUCID Knowledge Base")

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origin_list,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def _unhandled_exception(request: Request, exc: Exception) -> JSONResponse:
    """Log the full traceback and return a descriptive 500."""
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={"detail": f"{type(exc).__name__}: {exc}"},
    )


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

    @app.get("/icons.svg")
    async def serve_icons() -> FileResponse:
        return FileResponse(FRONTEND_DIST / "icons.svg")

    @app.get("/{full_path:path}")
    async def serve_spa(request: Request, full_path: str) -> FileResponse:
        """Catch-all: serve index.html for any route not matched above.

        This enables client-side routing (React Router) — requests to
        /library, /rag, etc. all receive index.html and the JS router
        takes over from there.
        """
        # If a specific file exists in dist, serve it directly
        file_path = FRONTEND_DIST / full_path
        if full_path and file_path.is_file():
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
