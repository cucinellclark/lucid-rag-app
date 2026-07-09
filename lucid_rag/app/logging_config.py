"""Logging setup for the app.

We configure a dedicated ``lucid_rag`` logger (parent of every ``lucid_rag.app.*``
module logger) with its own stderr handler and ``propagate = False``, so our logs
appear alongside uvicorn's without interfering with uvicorn's own loggers or being
duplicated by the root logger.
"""

from __future__ import annotations

import logging
import sys

_FORMAT = "%(asctime)s %(levelname)-8s %(name)s: %(message)s"
_DATEFMT = "%H:%M:%S"


def setup_logging(level: str = "INFO") -> None:
    """Idempotent: safe to call from both the API app and the ingest CLI."""
    logger = logging.getLogger("lucid_rag")
    logger.setLevel(level.upper())
    logger.propagate = False

    if not logger.handlers:
        handler = logging.StreamHandler(sys.stderr)
        handler.setFormatter(logging.Formatter(_FORMAT, datefmt=_DATEFMT))
        logger.addHandler(handler)
