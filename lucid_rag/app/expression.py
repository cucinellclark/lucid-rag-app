"""Gene Explorer API: expression data endpoints.

Serves differential expression data from the pre-built SQLite database.
"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import aiosqlite
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from lucid_rag.app.config import get_settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/expression", tags=["expression"])

# ---------------------------------------------------------------------------
# Database connection management
# ---------------------------------------------------------------------------
_db: aiosqlite.Connection | None = None


def _db_path() -> Path:
    settings = get_settings()
    return settings._abs(settings.expression_db_path)


async def get_db() -> aiosqlite.Connection:
    """Return the shared database connection, opening it on first call."""
    global _db
    if _db is None:
        path = _db_path()
        if not path.exists():
            raise RuntimeError(f"Expression database not found: {path}")
        _db = await aiosqlite.connect(str(path), check_same_thread=False)
        _db.row_factory = aiosqlite.Row
        await _db.execute("PRAGMA query_only=ON")
        await _db.execute("PRAGMA cache_size=-128000")  # 128 MB
        logger.info("Opened expression database: %s", path)
    return _db


async def close_db() -> None:
    """Close the database connection."""
    global _db
    if _db is not None:
        await _db.close()
        _db = None
        logger.info("Closed expression database")


# ---------------------------------------------------------------------------
# Response models
# ---------------------------------------------------------------------------
class DatasetInfo(BaseModel):
    dataset_id: str
    name: str
    description: str | None


class StudyInfo(BaseModel):
    study_id: str
    name: str
    cell_type: str | None
    description: str | None
    datasets: list[DatasetInfo]


class StudiesResponse(BaseModel):
    studies: list[StudyInfo]


class GenesResponse(BaseModel):
    genes: list[str]


class ExpressionRow(BaseModel):
    gene: str
    baseMean: float | None
    log2FoldChange: float | None
    lfcSE: float | None
    stat: float | None
    pvalue: float | None
    padj: float | None
    condition: str | None
    dose: str | None
    week: int | None


class ExpressionResult(BaseModel):
    gene: str
    dataset_id: str
    rows: list[ExpressionRow]
    x_axis: str
    grouping: str | None


class StudyExpressionResult(BaseModel):
    study_id: str
    study_name: str
    cell_type: str | None
    dataset_id: str
    gene: str
    rows: list[ExpressionRow]
    x_axis: str
    grouping: str | None


class AllStudiesExpressionResponse(BaseModel):
    gene: str
    results: list[StudyExpressionResult]


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@router.get("/studies", response_model=StudiesResponse)
async def get_studies() -> StudiesResponse:
    """Return all studies and their datasets."""
    db = await get_db()

    studies: dict[str, StudyInfo] = {}

    async with db.execute("SELECT * FROM studies ORDER BY study_id") as cursor:
        async for row in cursor:
            studies[row["study_id"]] = StudyInfo(
                study_id=row["study_id"],
                name=row["name"],
                cell_type=row["cell_type"],
                description=row["description"],
                datasets=[],
            )

    async with db.execute(
        "SELECT * FROM datasets ORDER BY study_id, dataset_id"
    ) as cursor:
        async for row in cursor:
            sid = row["study_id"]
            if sid in studies:
                studies[sid].datasets.append(
                    DatasetInfo(
                        dataset_id=row["dataset_id"],
                        name=row["name"],
                        description=row["description"],
                    )
                )

    return StudiesResponse(studies=list(studies.values()))


@router.get("/genes", response_model=GenesResponse)
async def search_genes(
    q: str = Query("", description="Gene name prefix"),
    limit: int = Query(20, ge=1, le=100, description="Max results"),
) -> GenesResponse:
    """Autocomplete: return gene names matching the given prefix."""
    if not q:
        return GenesResponse(genes=[])

    db = await get_db()
    # Case-insensitive prefix search
    async with db.execute(
        "SELECT gene FROM genes WHERE gene LIKE ? ORDER BY gene LIMIT ?",
        (q + "%", limit),
    ) as cursor:
        genes = [row["gene"] async for row in cursor]

    return GenesResponse(genes=genes)


@router.get("/gene/{gene}", response_model=AllStudiesExpressionResponse)
async def get_gene_all_studies(gene: str) -> AllStudiesExpressionResponse:
    """Return expression data for a gene across all datasets."""
    db = await get_db()

    # Try exact match first, then case-insensitive
    async with db.execute(
        "SELECT gene FROM genes WHERE gene = ?", (gene,)
    ) as cursor:
        row = await cursor.fetchone()

    if row is None:
        # Case-insensitive fallback
        async with db.execute(
            "SELECT gene FROM genes WHERE gene COLLATE NOCASE = ?", (gene,)
        ) as cursor:
            row = await cursor.fetchone()

    if row is None:
        raise HTTPException(
            status_code=404, detail=f"Gene '{gene}' not found"
        )

    canonical_gene = row["gene"]

    # Get all studies
    studies_info: dict[str, tuple[str, str | None]] = {}
    async with db.execute("SELECT study_id, name, cell_type FROM studies") as cursor:
        async for r in cursor:
            studies_info[r["study_id"]] = (r["name"], r["cell_type"])

    # Get all datasets
    dataset_to_study: dict[str, str] = {}
    async with db.execute("SELECT dataset_id, study_id FROM datasets") as cursor:
        async for r in cursor:
            dataset_to_study[r["dataset_id"]] = r["study_id"]

    # Fetch expression data across all datasets
    async with db.execute(
        """
        SELECT dataset_id, gene, baseMean, log2FoldChange, lfcSE, stat,
               pvalue, padj, condition, dose, week
        FROM expression
        WHERE gene = ?
        ORDER BY dataset_id, week, dose
        """,
        (canonical_gene,),
    ) as cursor:
        # Group rows by dataset
        dataset_rows: dict[str, list[ExpressionRow]] = {}
        async for r in cursor:
            did = r["dataset_id"]
            if did not in dataset_rows:
                dataset_rows[did] = []
            dataset_rows[did].append(
                ExpressionRow(
                    gene=r["gene"],
                    baseMean=r["baseMean"],
                    log2FoldChange=r["log2FoldChange"],
                    lfcSE=r["lfcSE"],
                    stat=r["stat"],
                    pvalue=r["pvalue"],
                    padj=r["padj"],
                    condition=r["condition"],
                    dose=r["dose"],
                    week=r["week"],
                )
            )

    # Display order for studies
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
    order_map = {sid: i for i, sid in enumerate(STUDY_ORDER)}

    results: list[StudyExpressionResult] = []
    for did, rows in dataset_rows.items():
        sid = dataset_to_study.get(did, did)
        study_name, cell_type = studies_info.get(sid, (sid, None))
        grouping = "dose"
        results.append(
            StudyExpressionResult(
                study_id=sid,
                study_name=study_name,
                cell_type=cell_type,
                dataset_id=did,
                gene=canonical_gene,
                rows=rows,
                x_axis="week",
                grouping=grouping,
            )
        )

    results.sort(key=lambda r: order_map.get(r.study_id, 999))

    return AllStudiesExpressionResponse(gene=canonical_gene, results=results)


@router.get("/data/{dataset_id}/{gene}", response_model=ExpressionResult)
async def get_expression_data(dataset_id: str, gene: str) -> ExpressionResult:
    """Return all expression rows for a gene within a dataset."""
    db = await get_db()

    # Verify dataset exists
    async with db.execute(
        "SELECT dataset_id FROM datasets WHERE dataset_id = ?", (dataset_id,)
    ) as cursor:
        if await cursor.fetchone() is None:
            raise HTTPException(status_code=404, detail=f"Dataset not found: {dataset_id}")

    # Fetch expression data, case-insensitive gene match
    async with db.execute(
        """
        SELECT gene, baseMean, log2FoldChange, lfcSE, stat, pvalue, padj,
               condition, dose, week
        FROM expression
        WHERE dataset_id = ? AND gene = ?
        ORDER BY week, dose
        """,
        (dataset_id, gene),
    ) as cursor:
        rows = [
            ExpressionRow(
                gene=row["gene"],
                baseMean=row["baseMean"],
                log2FoldChange=row["log2FoldChange"],
                lfcSE=row["lfcSE"],
                stat=row["stat"],
                pvalue=row["pvalue"],
                padj=row["padj"],
                condition=row["condition"],
                dose=row["dose"],
                week=row["week"],
            )
            async for row in cursor
        ]

    if not rows:
        # Try case-insensitive search
        async with db.execute(
            """
            SELECT gene, baseMean, log2FoldChange, lfcSE, stat, pvalue, padj,
                   condition, dose, week
            FROM expression
            WHERE dataset_id = ? AND gene COLLATE NOCASE = ?
            ORDER BY week, dose
            """,
            (dataset_id, gene),
        ) as cursor:
            rows = [
                ExpressionRow(
                    gene=row["gene"],
                    baseMean=row["baseMean"],
                    log2FoldChange=row["log2FoldChange"],
                    lfcSE=row["lfcSE"],
                    stat=row["stat"],
                    pvalue=row["pvalue"],
                    padj=row["padj"],
                    condition=row["condition"],
                    dose=row["dose"],
                    week=row["week"],
                )
                async for row in cursor
            ]

    if not rows:
        raise HTTPException(
            status_code=404,
            detail=f"Gene '{gene}' not found in dataset '{dataset_id}'",
        )

    grouping = "dose"
    return ExpressionResult(
        gene=rows[0].gene,  # Use the actual gene name from DB
        dataset_id=dataset_id,
        rows=rows,
        x_axis="week",
        grouping=grouping,
    )
