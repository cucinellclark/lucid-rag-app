"""FastAPI app: health check + documents catalog + static file serving."""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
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


# Mount static files for serving LUCID documents
# Path: main.py -> app/ -> lucid_rag/ -> lucid-rag-app/ -> WebApp/ -> lucid_documents/
static_path = Path(__file__).parent.parent.parent.parent / "lucid_documents"
if static_path.exists():
    app.mount("/static", StaticFiles(directory=str(static_path)), name="static")
    logger.info("Mounted static files from %s", static_path)
else:
    logger.warning("Static files directory not found at %s", static_path)
