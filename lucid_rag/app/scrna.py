"""RPE1 Experiment 4 single-cell API.

Week-9 PARSE 3' KO-versus-WT contrasts from lucid_scrna.db. This router does
not read lucid_expression.db or lucid_pathway.db.
"""

from __future__ import annotations

import logging
from pathlib import Path

import aiosqlite
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from lucid_rag.app.config import get_settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/scrna", tags=["scrna"])

DOSES = ("0", "A", "B", "C", "D", "E")
PHASES = ("G1", "S", "G2M")
COLLECTIONS = ("hallmark", "reactome", "go_bp")
SOURCES = ("contrast", "abc")
DEFAULT_COLLECTION = "hallmark"
BROWSE_LIMIT = 50

_PREFIX = {
    "hallmark": "HALLMARK_",
    "reactome": "REACTOME_",
    "go_bp": "GOBP_",
}

_db: aiosqlite.Connection | None = None


def _db_path() -> Path:
    settings = get_settings()
    return settings._abs(settings.scrna_db_path)


async def get_db() -> aiosqlite.Connection:
    """Return the shared single-cell database, opening it on first call."""
    global _db
    if _db is None:
        path = _db_path()
        if not path.exists():
            raise RuntimeError(f"Single-cell database not found: {path}")
        _db = await aiosqlite.connect(str(path), check_same_thread=False)
        _db.row_factory = aiosqlite.Row
        await _db.execute("PRAGMA query_only=ON")
        await _db.execute("PRAGMA cache_size=-64000")
        logger.info("Opened single-cell database: %s", path)
    return _db


async def close_db() -> None:
    """Close the single-cell database connection."""
    global _db
    if _db is not None:
        await _db.close()
        _db = None
        logger.info("Closed single-cell database")


class GenesResponse(BaseModel):
    genes: list[str]


class GeneRow(BaseModel):
    phase: str
    dose: str
    avg_log2fc: float | None
    pct_ko: float | None
    pct_wt: float | None
    p_val_adj: float | None


class AbsentContrast(BaseModel):
    dose: str
    phase: str


class GeneResponse(BaseModel):
    gene: str
    rows: list[GeneRow]
    absent: list[AbsentContrast]


class PathwayTerm(BaseModel):
    pathway: str
    label: str


class PathwaysResponse(BaseModel):
    collection: str
    source: str
    terms: list[PathwayTerm]
    total: int


class PathwayRow(BaseModel):
    dose: str
    phase: str
    nes: float | None
    padj: float | None


class PathwayResponse(BaseModel):
    collection: str
    source: str
    pathway: str
    label: str
    rows: list[PathwayRow]


def pathway_label(collection: str, pathway: str) -> str:
    """Drop the collection prefix and show the gene-set name with spaces."""
    prefix = _PREFIX.get(collection, "")
    name = pathway[len(prefix):] if pathway.startswith(prefix) else pathway
    return name.replace("_", " ")


def _like_contains(query: str) -> str:
    """Substring pattern. Spaces match underscores in the stored gene-set id."""
    folded = query.replace(" ", "_")
    escaped = folded.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _check_collection(collection: str) -> str:
    if collection not in COLLECTIONS:
        raise HTTPException(status_code=400, detail=f"Unknown collection '{collection}'")
    return collection


def _check_source(source: str) -> str:
    if source not in SOURCES:
        raise HTTPException(status_code=400, detail=f"Unknown pathway source '{source}'")
    return source


def _contrast_key(dose: str, phase: str) -> tuple[int, int]:
    return (DOSES.index(dose), PHASES.index(phase))


def _phase_key(phase: str) -> int:
    return PHASES.index(phase) if phase in PHASES else 99


@router.get("/genes", response_model=GenesResponse)
async def search_genes(
    q: str = Query("", description="Gene name prefix"),
    limit: int = Query(20, ge=1, le=50, description="Max results"),
) -> GenesResponse:
    """Autocomplete gene symbols. Matching is case-insensitive."""
    query = q.strip()
    if not query:
        return GenesResponse(genes=[])

    db = await get_db()
    async with db.execute(
        "SELECT gene FROM genes WHERE gene LIKE ? ORDER BY gene LIMIT ?",
        (query + "%", limit),
    ) as cursor:
        genes = [row["gene"] async for row in cursor]
    return GenesResponse(genes=genes)


@router.get("/gene/{gene}", response_model=GeneResponse)
async def get_gene(gene: str) -> GeneResponse:
    """Return every stored dose and phase for one gene."""
    db = await get_db()
    canonical = await _resolve_gene(db, gene.strip())
    if canonical is None:
        raise HTTPException(status_code=404, detail=f"Gene '{gene}' not found")

    rows: list[GeneRow] = []
    async with db.execute(
        """
        SELECT phase, dose, avg_log2fc, pct_ko, pct_wt, p_val_adj
        FROM de
        WHERE gene = ?
        """,
        (canonical,),
    ) as cursor:
        async for row in cursor:
            rows.append(
                GeneRow(
                    phase=row["phase"],
                    dose=row["dose"],
                    avg_log2fc=row["avg_log2fc"],
                    pct_ko=row["pct_ko"],
                    pct_wt=row["pct_wt"],
                    p_val_adj=row["p_val_adj"],
                )
            )

    rows.sort(key=lambda row: _contrast_key(row.dose, row.phase))
    present = {(row.dose, row.phase) for row in rows}
    absent = [
        AbsentContrast(dose=dose, phase=phase)
        for dose in DOSES
        for phase in PHASES
        if (dose, phase) not in present
    ]
    return GeneResponse(gene=canonical, rows=rows, absent=absent)


@router.get("/pathways", response_model=PathwaysResponse)
async def search_pathways(
    collection: str = Query(DEFAULT_COLLECTION, description="hallmark, reactome, or go_bp"),
    source: str = Query("contrast", description="contrast or abc"),
    q: str = Query("", description="Gene-set substring. Empty returns the first names A to Z."),
    limit: int = Query(BROWSE_LIMIT, ge=1, le=BROWSE_LIMIT),
) -> PathwaysResponse:
    """Browse one collection. An empty query returns the first names alphabetically."""
    collection = _check_collection(collection)
    source = _check_source(source)
    query = q.strip()
    db = await get_db()

    if query:
        where = "source = ? AND collection = ? AND pathway LIKE ? ESCAPE '\\'"
        params: tuple[str, ...] = (source, collection, _like_contains(query))
    else:
        where = "source = ? AND collection = ?"
        params = (source, collection)

    async with db.execute(
        f"SELECT COUNT(*) AS n FROM pathway_terms WHERE {where}",
        params,
    ) as cursor:
        total_row = await cursor.fetchone()
    total = int(total_row["n"]) if total_row is not None else 0

    async with db.execute(
        f"SELECT pathway FROM pathway_terms WHERE {where} ORDER BY pathway LIMIT ?",
        (*params, limit),
    ) as cursor:
        terms = [
            PathwayTerm(pathway=row["pathway"], label=pathway_label(collection, row["pathway"]))
            async for row in cursor
        ]
    return PathwaysResponse(collection=collection, source=source, terms=terms, total=total)


@router.get("/pathway/{pathway:path}", response_model=PathwayResponse)
async def get_pathway(
    pathway: str,
    collection: str = Query(DEFAULT_COLLECTION),
    source: str = Query("contrast"),
) -> PathwayResponse:
    """Return NES for one gene set. ABC is one value per phase."""
    collection = _check_collection(collection)
    source = _check_source(source)
    db = await get_db()
    canonical = await _resolve_pathway(db, source, collection, pathway.strip())
    if canonical is None:
        if source == "abc":
            detail = f"Pathway '{pathway}' is not in the A ∩ B ∩ C table"
        else:
            detail = f"Pathway '{pathway}' not found"
        raise HTTPException(status_code=404, detail=detail)

    rows: list[PathwayRow] = []
    async with db.execute(
        """
        SELECT dose, phase, nes, padj
        FROM pathways
        WHERE source = ? AND collection = ? AND pathway = ?
        """,
        (source, collection, canonical),
    ) as cursor:
        async for row in cursor:
            rows.append(
                PathwayRow(
                    dose=row["dose"],
                    phase=row["phase"],
                    nes=row["nes"],
                    padj=row["padj"],
                )
            )

    if source == "abc":
        rows.sort(key=lambda row: _phase_key(row.phase))
    else:
        rows.sort(key=lambda row: _contrast_key(row.dose, row.phase))

    return PathwayResponse(
        collection=collection,
        source=source,
        pathway=canonical,
        label=pathway_label(collection, canonical),
        rows=rows,
    )


async def _resolve_gene(db: aiosqlite.Connection, gene: str) -> str | None:
    async with db.execute("SELECT gene FROM genes WHERE gene = ?", (gene,)) as cursor:
        row = await cursor.fetchone()
    if row is not None:
        return row["gene"]

    async with db.execute(
        "SELECT gene FROM genes WHERE gene = ? COLLATE NOCASE",
        (gene,),
    ) as cursor:
        matches = [row["gene"] async for row in cursor]
    if len(matches) == 1:
        return matches[0]
    return None


async def _resolve_pathway(
    db: aiosqlite.Connection,
    source: str,
    collection: str,
    pathway: str,
) -> str | None:
    async with db.execute(
        """
        SELECT pathway FROM pathway_terms
        WHERE source = ? AND collection = ? AND pathway = ?
        """,
        (source, collection, pathway),
    ) as cursor:
        row = await cursor.fetchone()
    if row is not None:
        return row["pathway"]

    async with db.execute(
        """
        SELECT pathway FROM pathway_terms
        WHERE source = ? AND collection = ? AND pathway = ? COLLATE NOCASE
        """,
        (source, collection, pathway),
    ) as cursor:
        matches = [row["pathway"] async for row in cursor]
    if len(matches) == 1:
        return matches[0]
    return None
