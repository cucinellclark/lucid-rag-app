"""Cell Painting 53BP1 classification API.

The cohort is plate 3 H2AX antibody wells with exclude_from_summary = 0.
Crops stay on the read-only results directory. This module stores labels in
its own database and draws H2AX and 53BP1 on request.

The automated PanNuclear flag is not part of the response. A nucleus can be
mostly above the 3x background cutoff and still look punctate, so the
classification screen does not receive that flag, the foci count, or the
mean intensity.
"""

from __future__ import annotations

import asyncio
import io
import logging
import math
import os
import re
import sqlite3
import threading
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any, NamedTuple

import aiosqlite
import numpy as np
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response
from PIL import Image
from pydantic import BaseModel

from lucid_rag.app.config import get_settings

if TYPE_CHECKING:
    from collections.abc import Mapping, Sequence
    from pathlib import Path

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/cellpainting", tags=["cellpainting"])

# Crop stack: Hoechst, H2AX, nucleic-acid stain, channel 7, channel 8, 53BP1.
CHANNEL_INDEX = {"h2ax": 1, "53bp1": 5}
MEAN_FIELDS = {
    "h2ax": ("h2ax_mean", "h2ax_mean_over_bg"),
    "53bp1": ("bp1_mean", "bp1_mean_over_bg"),
}
LABELS = frozenset({"pan-nuclear", "punctate", "unsure"})
DILUTIONS = frozenset({"all", "1:50", "1:100", "1:500"})
COMPOUNDS = frozenset({"all", "dmso", "etoposide"})
STATUSES = frozenset({"unlabeled", "pan-nuclear", "punctate", "unsure", "any"})
WHITE_POINT_FACTOR = 8.0
OUTLINE_RGB = (40, 220, 255)
_CELL_ID = re.compile(r"^[A-Za-z0-9_.-]+$")

_NUCLEI_BODY = """
    cell_id            TEXT PRIMARY KEY,
    well_name          TEXT NOT NULL,
    stain              TEXT NOT NULL,
    dilution           TEXT NOT NULL,
    compound           TEXT NOT NULL,
    concentration      REAL NOT NULL,
    h2ax_mean          REAL,
    h2ax_mean_over_bg  REAL,
    bp1_mean           REAL,
    bp1_mean_over_bg   REAL
"""

_ANNOTATIONS_BODY = """
    cell_id     TEXT PRIMARY KEY REFERENCES nuclei(cell_id),
    label       TEXT NOT NULL,
    updated_at  TEXT NOT NULL
"""

INSERT_NUCLEUS = """
INSERT INTO nuclei (
    cell_id, well_name, stain, dilution, compound, concentration,
    h2ax_mean, h2ax_mean_over_bg, bp1_mean, bp1_mean_over_bg
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
"""

_db: aiosqlite.Connection | None = None


class CatalogNucleus(NamedTuple):
    """One nuclei-table row. A tuple so sqlite3.executemany can write it."""

    cell_id: str
    well_name: str
    stain: str
    dilution: str
    compound: str
    concentration: float
    h2ax_mean: float | None
    h2ax_mean_over_bg: float | None
    bp1_mean: float | None
    bp1_mean_over_bg: float | None


class PreviewError(Exception):
    """The crop or mask cannot be drawn for this nucleus."""


class SummaryOut(BaseModel):
    total: int
    unlabeled: int
    by_label: dict[str, int]


class QueueOut(BaseModel):
    cell_ids: list[str]
    total: int
    labeled: int
    unlabeled: int


class NucleusOut(BaseModel):
    cell_id: str
    plate: str
    well_name: str
    dilution: str
    compound: str
    concentration: float
    label: str | None


class AnnotationIn(BaseModel):
    label: str


class AnnotationOut(BaseModel):
    cell_id: str
    label: str
    updated_at: str


def _create_sql(table: str, body: str, *, if_not_exists: bool) -> str:
    kind = "CREATE TABLE IF NOT EXISTS" if if_not_exists else "CREATE TABLE"
    return f"{kind} {table} ({body})"


def _table_exists(conn: sqlite3.Connection, name: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
        (name,),
    ).fetchone()
    return row is not None


def initialize_database(path: Path) -> None:
    """Create an empty catalog. Used by tests; the build script replaces nuclei."""
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path)
    try:
        conn.execute("PRAGMA foreign_keys=OFF")
        conn.execute(_create_sql("nuclei", _NUCLEI_BODY, if_not_exists=True))
        conn.execute(_create_sql("annotations", _ANNOTATIONS_BODY, if_not_exists=True))
        conn.commit()
    finally:
        conn.close()


def replace_nuclei(db_path: Path, rows: Sequence[CatalogNucleus]) -> int:
    """Replace the nuclei table and leave annotation rows untouched."""
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db_path)
    try:
        conn.execute("PRAGMA foreign_keys=OFF")
        keep_annotations = _table_exists(conn, "annotations")
        conn.execute("DROP TABLE IF EXISTS nuclei")
        conn.execute(_create_sql("nuclei", _NUCLEI_BODY, if_not_exists=False))
        if not keep_annotations:
            conn.execute(
                _create_sql("annotations", _ANNOTATIONS_BODY, if_not_exists=False)
            )
        conn.executemany(INSERT_NUCLEUS, list(rows))
        conn.commit()
    finally:
        conn.close()
    return len(rows)


def _text(row: Mapping[str, str], key: str) -> str:
    return (row.get(key) or "").strip()


def _optional_float(value: str) -> float | None:
    if not value:
        return None
    try:
        number = float(value)
    except ValueError:
        return None
    if not math.isfinite(number):
        return None
    return number


def _is_zero(value: str) -> bool:
    try:
        return float(value) == 0.0
    except ValueError:
        return False


def include_in_cohort(row: Mapping[str, str]) -> bool:
    """Plate 3 H2AX wells that the dose-plate summary kept.

    Plate 1 is H2AX without 53BP1. Plate 2 is 53BP1 without H2AX.
    A nuclear-stain-only well has a channel 9 image that is not 53BP1.
    """
    if _text(row, "plate_id") != "P3":
        return False
    if "H2Ax" not in _text(row, "stain"):
        return False
    return _is_zero(_text(row, "exclude_from_summary"))


def dilution_from_stain(stain: str) -> str | None:
    # "1:500" contains the substring "1:50", so the longer token is tested first.
    for dilution in ("1:500", "1:100", "1:50"):
        if dilution in stain:
            return dilution
    return None


def catalog_record(
    row: Mapping[str, str],
    crop_names: set[str],
    mask_names: set[str],
) -> CatalogNucleus | None:
    """Return a catalog row, or None when the cohort or the files reject it."""
    if not include_in_cohort(row):
        return None
    cell_id = _text(row, "cell_id")
    if _CELL_ID.fullmatch(cell_id) is None:
        return None
    stain = _text(row, "stain")
    dilution = dilution_from_stain(stain)
    if dilution is None:
        return None
    if f"{cell_id}.tif" not in crop_names or f"{cell_id}_nucleus.tif" not in mask_names:
        return None
    well_name = _text(row, "well_name")
    compound = _text(row, "compound")
    concentration = _optional_float(_text(row, "concentration"))
    if not well_name or not compound or concentration is None:
        return None
    return CatalogNucleus(
        cell_id,
        well_name,
        stain,
        dilution,
        compound,
        concentration,
        _optional_float(_text(row, "Damage_H2AX_MeanIntensity")),
        _optional_float(_text(row, "Damage_H2AX_MeanOverBackground")),
        _optional_float(_text(row, "Damage_53BP1_MeanIntensity")),
        _optional_float(_text(row, "Damage_53BP1_MeanOverBackground")),
    )


def cache_dir() -> Path:
    return get_settings()._abs("data/cellpainting_preview_cache")


def results_dir() -> Path:
    return get_settings().cellpainting_results_dir_abs


def _db_path() -> Path:
    return get_settings().cellpainting_db_path_abs


async def get_db() -> aiosqlite.Connection:
    """Return the shared writable annotation database."""
    global _db
    if _db is None:
        path = _db_path()
        if not path.is_file():
            raise HTTPException(
                status_code=503,
                detail="Cell Painting catalog is not built.",
            )
        _db = await aiosqlite.connect(str(path), check_same_thread=False)
        _db.row_factory = aiosqlite.Row
        await _db.execute("PRAGMA foreign_keys=ON")
        logger.info("Opened cell painting database: %s", path)
    return _db


async def close_db() -> None:
    """Close the annotation database."""
    global _db
    if _db is not None:
        await _db.close()
        _db = None
        logger.info("Closed cell painting database")


def _as_int(value: object) -> int:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return 0
    return int(value)


def _require_cell_id(cell_id: str) -> None:
    if _CELL_ID.fullmatch(cell_id) is None:
        raise HTTPException(status_code=404, detail="Nucleus not found")


def _plate(cell_id: str) -> str:
    plate, separator, _rest = cell_id.partition("_")
    if separator and plate:
        return plate
    return "P3"


def _check_filters(
    dilution: str,
    compound: str,
    status: str,
    min_h2ax: float | None,
) -> None:
    if dilution not in DILUTIONS:
        raise HTTPException(
            status_code=400,
            detail="dilution must be all, 1:50, 1:100, or 1:500",
        )
    if compound.lower() not in COMPOUNDS:
        raise HTTPException(
            status_code=400,
            detail="compound must be all, DMSO, or etoposide",
        )
    if status not in STATUSES:
        raise HTTPException(
            status_code=400,
            detail="status must be unlabeled, pan-nuclear, punctate, unsure, or any",
        )
    if min_h2ax is not None and not math.isfinite(min_h2ax):
        raise HTTPException(
            status_code=400,
            detail="min_h2ax must be a finite number",
        )


def _where(
    dilution: str,
    compound: str,
    status: str,
    min_h2ax: float | None,
) -> tuple[str, list[str | float]]:
    clauses: list[str] = []
    params: list[str | float] = []
    if dilution != "all":
        clauses.append("n.dilution = ?")
        params.append(dilution)
    if compound.lower() != "all":
        clauses.append("LOWER(n.compound) = ?")
        params.append(compound.lower())
    if min_h2ax is not None:
        clauses.append("n.h2ax_mean_over_bg >= ?")
        params.append(min_h2ax)
    if status == "unlabeled":
        clauses.append("a.label IS NULL")
    elif status != "any":
        clauses.append("a.label = ?")
        params.append(status)
    if not clauses:
        return "", params
    return "WHERE " + " AND ".join(clauses), params


def background_level(
    mean: float | None,
    mean_over_background: float | None,
) -> float | None:
    """Invert mean-over-background to the per-channel background level."""
    if mean is None or mean_over_background is None:
        return None
    if not math.isfinite(mean) or not math.isfinite(mean_over_background):
        return None
    if mean_over_background == 0:
        return None
    level = mean / mean_over_background
    if not math.isfinite(level):
        return None
    return level


def nucleus_edge(mask: Any) -> Any:
    """True on mask pixels that touch the outside of the nucleus."""
    binary = np.asarray(mask) > 0
    padded = np.pad(binary, 1, mode="constant", constant_values=False)
    center = padded[1:-1, 1:-1]
    neighbors = (
        padded[:-2, :-2],
        padded[:-2, 1:-1],
        padded[:-2, 2:],
        padded[1:-1, :-2],
        padded[1:-1, 2:],
        padded[2:, :-2],
        padded[2:, 1:-1],
        padded[2:, 2:],
    )
    interior = center.copy()
    for neighbor in neighbors:
        interior &= neighbor
    return center & ~interior


def render_png(channel: Any, mask: Any, white: float) -> bytes:
    """Grayscale with black at 0 and white at `white`, plus a cyan outline.

    `white` is 8 times the channel background. Each crop is not stretched
    to its own min and max.
    """
    channel_array = np.asarray(channel, dtype=np.float64)
    mask_array = np.asarray(mask)
    if channel_array.ndim != 2 or mask_array.ndim != 2:
        raise PreviewError("image shape")
    if channel_array.shape != mask_array.shape:
        raise PreviewError("image shape")
    if not math.isfinite(white) or white <= 0:
        gray = np.zeros(channel_array.shape, dtype=np.uint8)
    else:
        scaled = np.clip(channel_array / white, 0.0, 1.0)
        gray = np.rint(scaled * 255.0).astype(np.uint8)
    rgb = np.stack((gray, gray, gray), axis=-1)
    rgb[nucleus_edge(mask_array)] = OUTLINE_RGB
    image = Image.fromarray(rgb, mode="RGB")
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    payload: bytes = buffer.getvalue()
    return payload


def read_tiff_page(path: Path, index: int) -> Any:
    if not path.is_file():
        raise PreviewError(str(path))
    try:
        with Image.open(path) as image:
            frames = int(getattr(image, "n_frames", 1))
            if index < 0 or index >= frames:
                raise PreviewError(f"{path} frame {index}")
            image.seek(index)
            return np.array(image, dtype=np.float32)
    except PreviewError:
        raise
    except Exception as exc:
        raise PreviewError(str(path)) from exc


def render_preview_file(
    crop_path: Path,
    mask_path: Path,
    channel: str,
    mean: float | None,
    mean_over_background: float | None,
    destination: Path,
) -> None:
    background = background_level(mean, mean_over_background)
    if background is None:
        raise PreviewError("background")
    channel_image = read_tiff_page(crop_path, CHANNEL_INDEX[channel])
    mask = read_tiff_page(mask_path, 0)
    png = render_png(channel_image, mask, WHITE_POINT_FACTOR * background)
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_name(
        f".{destination.name}.{os.getpid()}.{threading.get_ident()}.tmp"
    )
    try:
        temporary.write_bytes(png)
        temporary.replace(destination)
    except Exception:
        temporary.unlink(missing_ok=True)
        raise


async def _nucleus_row(cell_id: str) -> aiosqlite.Row:
    db = await get_db()
    async with db.execute(
        """
        SELECT n.cell_id, n.well_name, n.dilution, n.compound, n.concentration,
               n.h2ax_mean, n.h2ax_mean_over_bg, n.bp1_mean, n.bp1_mean_over_bg,
               a.label
        FROM nuclei n
        LEFT JOIN annotations a ON a.cell_id = n.cell_id
        WHERE n.cell_id = ?
        """,
        (cell_id,),
    ) as cursor:
        row = await cursor.fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Nucleus not found")
    return row


def _float_field(row: aiosqlite.Row, key: str) -> float | None:
    value = row[key]
    if value is None:
        return None
    number = float(value)
    if not math.isfinite(number):
        return None
    return number


@router.get("/summary", response_model=SummaryOut)
async def get_summary() -> SummaryOut:
    """Cohort size and how many nuclei have each label."""
    db = await get_db()
    async with db.execute(
        """
        SELECT
            COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN a.label IS NULL THEN 1 ELSE 0 END), 0) AS unlabeled,
            COALESCE(SUM(CASE WHEN a.label = 'pan-nuclear' THEN 1 ELSE 0 END), 0)
                AS pan_nuclear,
            COALESCE(SUM(CASE WHEN a.label = 'punctate' THEN 1 ELSE 0 END), 0)
                AS punctate,
            COALESCE(SUM(CASE WHEN a.label = 'unsure' THEN 1 ELSE 0 END), 0) AS unsure
        FROM nuclei n
        LEFT JOIN annotations a ON a.cell_id = n.cell_id
        """
    ) as cursor:
        row = await cursor.fetchone()
    if row is None:
        return SummaryOut(
            total=0,
            unlabeled=0,
            by_label={label: 0 for label in sorted(LABELS)},
        )
    return SummaryOut(
        total=_as_int(row["total"]),
        unlabeled=_as_int(row["unlabeled"]),
        by_label={
            "pan-nuclear": _as_int(row["pan_nuclear"]),
            "punctate": _as_int(row["punctate"]),
            "unsure": _as_int(row["unsure"]),
        },
    )


@router.get("/queue", response_model=QueueOut)
async def get_queue(
    dilution: str = "all",
    compound: str = "all",
    status: str = "unlabeled",
    offset: int = Query(0, ge=0),
    limit: int = Query(1, ge=1, le=20),
    min_h2ax: float | None = Query(None, ge=0),
) -> QueueOut:
    """Cell ids in cell_id order for the current filter.

    `total` counts the filter, including status. `labeled` and `unlabeled`
    count dilution, compound, and the H2AX cutoff, so the page can show
    progress while the queue itself stays on unlabeled nuclei.

    `min_h2ax` is a minimum nuclear mean divided by background. Omit it to
    include every intensity.
    """
    _check_filters(dilution, compound, status, min_h2ax)
    db = await get_db()
    scope_sql, scope_params = _where(dilution, compound, "any", min_h2ax)
    async with db.execute(
        f"""
        SELECT
            COUNT(*) AS matched,
            COALESCE(SUM(CASE WHEN a.label IS NULL THEN 1 ELSE 0 END), 0) AS unlabeled
        FROM nuclei n
        LEFT JOIN annotations a ON a.cell_id = n.cell_id
        {scope_sql}
        """,
        scope_params,
    ) as cursor:
        counts = await cursor.fetchone()
    matched = _as_int(counts["matched"]) if counts is not None else 0
    unlabeled = _as_int(counts["unlabeled"]) if counts is not None else 0

    where_sql, where_params = _where(dilution, compound, status, min_h2ax)
    async with db.execute(
        f"""
        SELECT n.cell_id
        FROM nuclei n
        LEFT JOIN annotations a ON a.cell_id = n.cell_id
        {where_sql}
        ORDER BY n.cell_id
        LIMIT ? OFFSET ?
        """,
        [*where_params, limit, offset],
    ) as cursor:
        cell_ids = [str(record["cell_id"]) async for record in cursor]
    status_total = matched if status == "any" else None
    if status_total is None:
        async with db.execute(
            f"""
            SELECT COUNT(*) AS total
            FROM nuclei n
            LEFT JOIN annotations a ON a.cell_id = n.cell_id
            {where_sql}
            """,
            where_params,
        ) as cursor:
            total_row = await cursor.fetchone()
        status_total = _as_int(total_row["total"]) if total_row is not None else 0
    return QueueOut(
        cell_ids=cell_ids,
        total=status_total,
        labeled=matched - unlabeled,
        unlabeled=unlabeled,
    )


@router.get("/nuclei/{cell_id}", response_model=NucleusOut)
async def get_nucleus(cell_id: str) -> NucleusOut:
    """Caption fields and the saved label. Intensity stats are omitted."""
    _require_cell_id(cell_id)
    row = await _nucleus_row(cell_id)
    return NucleusOut(
        cell_id=str(row["cell_id"]),
        plate=_plate(str(row["cell_id"])),
        well_name=str(row["well_name"]),
        dilution=str(row["dilution"]),
        compound=str(row["compound"]),
        concentration=float(row["concentration"]),
        label=None if row["label"] is None else str(row["label"]),
    )


@router.get("/nuclei/{cell_id}/image")
async def get_nucleus_image(cell_id: str, channel: str = Query(...)) -> Response:
    """PNG for H2AX or 53BP1, cached under data/cellpainting_preview_cache/."""
    if channel not in CHANNEL_INDEX:
        raise HTTPException(status_code=400, detail="channel must be h2ax or 53bp1")
    _require_cell_id(cell_id)
    cached = cache_dir() / f"{cell_id}_{channel}.png"
    if not cached.is_file():
        row = await _nucleus_row(cell_id)
        mean_key, background_key = MEAN_FIELDS[channel]
        try:
            await asyncio.to_thread(
                render_preview_file,
                results_dir() / "crops" / f"{cell_id}.tif",
                results_dir() / "masks" / f"{cell_id}_nucleus.tif",
                channel,
                _float_field(row, mean_key),
                _float_field(row, background_key),
                cached,
            )
        except PreviewError as exc:
            raise HTTPException(status_code=404, detail="Image not available") from exc
    if not cached.is_file():
        raise HTTPException(status_code=404, detail="Image not available")
    return Response(content=cached.read_bytes(), media_type="image/png")


@router.put("/nuclei/{cell_id}/annotation", response_model=AnnotationOut)
async def put_annotation(cell_id: str, body: AnnotationIn) -> AnnotationOut:
    """Insert or replace one label. The last write wins."""
    if body.label not in LABELS:
        raise HTTPException(
            status_code=400,
            detail="label must be pan-nuclear, punctate, or unsure",
        )
    _require_cell_id(cell_id)
    await _nucleus_row(cell_id)
    updated_at = datetime.now(UTC).isoformat()
    db = await get_db()
    await db.execute(
        """
        INSERT INTO annotations (cell_id, label, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(cell_id) DO UPDATE SET
            label = excluded.label,
            updated_at = excluded.updated_at
        """,
        (cell_id, body.label, updated_at),
    )
    await db.commit()
    return AnnotationOut(cell_id=cell_id, label=body.label, updated_at=updated_at)
