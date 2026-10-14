"""Pathway scores for the Gene Explorer.

Reads prerank NES and FDR for Hallmark, Reactome, and GO Biological Process
from lucid_pathway.db. Study names and display order come from the expression
database; this database does not copy them.
"""

from __future__ import annotations

import logging
from pathlib import Path

import aiosqlite
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from lucid_rag.app.config import get_settings
from lucid_rag.app.expression import get_db as get_expression_db

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/expression", tags=["expression"])

LIBRARIES = (
    "MSigDB_Hallmark_2020",
    "Reactome_2022",
    "GO_Biological_Process_2023",
)
DEFAULT_LIBRARY = "MSigDB_Hallmark_2020"
BROWSE_LIMIT = 50

# Same display order as get_gene_all_studies in expression.py.
STUDY_ORDER = [
    "rpe1_exp4_ko",
    "rpe1_exp4_wt",
    "rpe1_ko_vs_wt",
    "rpe1_exp3",
    "rpe1_exp2",
    "rpe1_exp1",
    "rpe1_recovery1",
    "huvec_exp1",
    "fibroblast_exp1",
    "fibroblast_exp2",
]

_db: aiosqlite.Connection | None = None


def _db_path() -> Path:
    settings = get_settings()
    return settings._abs(settings.pathway_db_path)


async def get_db() -> aiosqlite.Connection:
    """Return the shared pathway database connection, opening it on first call."""
    global _db
    if _db is None:
        path = _db_path()
        if not path.exists():
            raise RuntimeError(f"Pathway database not found: {path}")
        _db = await aiosqlite.connect(str(path), check_same_thread=False)
        _db.row_factory = aiosqlite.Row
        await _db.execute("PRAGMA query_only=ON")
        logger.info("Opened pathway database: %s", path)
    return _db


async def close_db() -> None:
    """Close the pathway database connection."""
    global _db
    if _db is not None:
        await _db.close()
        _db = None
        logger.info("Closed pathway database")


class PathwaysResponse(BaseModel):
    library: str
    terms: list[str]
    total: int


class PathwayRow(BaseModel):
    dose: str
    week: int
    nes: float | None
    fdr: float | None


class PathwayStudyResult(BaseModel):
    study_name: str
    cell_type: str | None
    dataset_id: str
    x_axis: str
    grouping: str
    rows: list[PathwayRow]


class AllStudiesPathwayResponse(BaseModel):
    library: str
    term: str
    results: list[PathwayStudyResult]


def _like_contains(query: str) -> str:
    """Substring pattern. %, _, and backslash in the query stay literal."""
    escaped = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _check_library(library: str) -> str:
    if library not in LIBRARIES:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown pathway library '{library}'",
        )
    return library


@router.get("/pathways", response_model=PathwaysResponse)
async def search_pathways(
    library: str = Query(DEFAULT_LIBRARY, description="Enrichr library name"),
    q: str = Query("", description="Term substring. Empty returns the first names A to Z."),
    limit: int = Query(BROWSE_LIMIT, ge=1, le=BROWSE_LIMIT, description="Max names to return"),
) -> PathwaysResponse:
    """Browse one library. An empty query returns the first names alphabetically."""
    library = _check_library(library)
    query = q.strip()
    db = await get_db()

    if query:
        where = "library = ? AND term LIKE ? ESCAPE '\\'"
        params: tuple[str, ...] = (library, _like_contains(query))
    else:
        where = "library = ?"
        params = (library,)

    async with db.execute(
        f"SELECT COUNT(*) AS n FROM terms WHERE {where}",
        params,
    ) as cursor:
        total_row = await cursor.fetchone()
    total = int(total_row["n"]) if total_row is not None else 0

    async with db.execute(
        f"SELECT term FROM terms WHERE {where} ORDER BY term LIMIT ?",
        (*params, limit),
    ) as cursor:
        terms = [row["term"] async for row in cursor]

    return PathwaysResponse(library=library, terms=terms, total=total)


@router.get("/pathway/{term:path}", response_model=AllStudiesPathwayResponse)
async def get_pathway_all_studies(
    term: str,
    library: str = Query(DEFAULT_LIBRARY, description="Enrichr library name"),
) -> AllStudiesPathwayResponse:
    """Return one stored term in one library across every dataset that has it."""
    library = _check_library(library)
    db = await get_db()
    canonical = await _resolve_term(db, library, term)
    if canonical is None:
        raise HTTPException(status_code=404, detail=f"Pathway term '{term}' not found")

    expression = await get_expression_db()
    studies_info: dict[str, tuple[str, str | None]] = {}
    async with expression.execute("SELECT study_id, name, cell_type FROM studies") as cursor:
        async for row in cursor:
            studies_info[row["study_id"]] = (row["name"], row["cell_type"])

    dataset_to_study: dict[str, str] = {}
    async with expression.execute("SELECT dataset_id, study_id FROM datasets") as cursor:
        async for row in cursor:
            dataset_to_study[row["dataset_id"]] = row["study_id"]

    dataset_rows: dict[str, list[PathwayRow]] = {}
    async with db.execute(
        """
        SELECT dataset_id, dose, week, nes, fdr
        FROM pathways
        WHERE library = ? AND term = ?
        ORDER BY dataset_id, week, dose
        """,
        (library, canonical),
    ) as cursor:
        async for row in cursor:
            dataset_id = row["dataset_id"]
            dataset_rows.setdefault(dataset_id, []).append(
                PathwayRow(
                    dose=row["dose"],
                    week=row["week"],
                    nes=row["nes"],
                    fdr=row["fdr"],
                )
            )

    order_map = {study_id: index for index, study_id in enumerate(STUDY_ORDER)}
    results: list[PathwayStudyResult] = []
    for dataset_id, rows in dataset_rows.items():
        study_id = dataset_to_study.get(dataset_id, dataset_id)
        study_name, cell_type = studies_info.get(study_id, (study_id, None))
        results.append(
            PathwayStudyResult(
                study_name=study_name,
                cell_type=cell_type,
                dataset_id=dataset_id,
                x_axis="week",
                grouping="dose",
                rows=rows,
            )
        )

    results.sort(key=lambda result: order_map.get(dataset_to_study.get(result.dataset_id, result.dataset_id), 999))
    return AllStudiesPathwayResponse(library=library, term=canonical, results=results)


async def _resolve_term(db: aiosqlite.Connection, library: str, term: str) -> str | None:
    """Exact match, then a single case-insensitive match within the library."""
    async with db.execute(
        "SELECT term FROM terms WHERE library = ? AND term = ?",
        (library, term),
    ) as cursor:
        row = await cursor.fetchone()
    if row is not None:
        return row["term"]

    async with db.execute(
        "SELECT term FROM terms WHERE library = ? AND term = ? COLLATE NOCASE",
        (library, term),
    ) as cursor:
        matches = [row["term"] async for row in cursor]
    if len(matches) == 1:
        return matches[0]
    return None
