"""Tools for the chat agent (/api/chat).

Each tool is a plain typed `async def` whose docstring is the description the
model sees. A tool returns a compact pydantic result for the model plus a `view`
reference: the browser uses the view to fetch the full data from the existing
REST route and draw it with the existing chart component, so full tables never
go through the stream.

A tool never raises for a bad argument. It returns `ToolError` with
`suggestions`, which the model recovers from.

Route handlers that take FastAPI `Query(...)` parameters are called with every
such argument passed explicitly; otherwise the default is a `Query` object, not
its value.
"""

from __future__ import annotations

import difflib
import json
import logging
import re
from typing import TYPE_CHECKING, Annotated, Any, Literal

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, BeforeValidator
from pydantic_ai import (
    RunContext,  # noqa: TC002 - pydantic-ai reads tool hints at runtime
)
from pydantic_ai.messages import ModelRequest, ToolReturnPart

from lucid_rag.app import datafiles, expression, mutations, pathway, scrna
from lucid_rag.app.config import REPO_ROOT, get_settings

if TYPE_CHECKING:
    from collections.abc import Awaitable, Callable
    from pathlib import Path

logger = logging.getLogger(__name__)

# padj / FDR threshold, the same one the charts use.
SIGNIFICANT = 0.05
# Rows per study before the size cap starts trimming.
MAX_ROWS = 15
# About 2,000 tokens at ~4 characters a token. For speed, not correctness.
MAX_RESULT_CHARS = 8000

# Decision D: chat must not present single-cell results more confidently than
# the Single Cell page does. Used by the system prompt and the scRNA tools.
SCRNA_CAVEAT = (
    "The single-cell database was rebuilt on 2026-10-22 with a corrected sample "
    "map, and one check of that rebuild is still unverified, so single-cell "
    "results are provisional."
)

PUBLIC_DIR = REPO_ROOT / "frontend" / "public"
HYPOTHESES_JSON = PUBLIC_DIR / "hypotheses.json"
EXPERIMENTS_JSON = PUBLIC_DIR / "experiments.json"
PINS_JSON = REPO_ROOT / "frontend" / "src" / "experiments" / "hypothesis-pins.json"


class ToolError(BaseModel):
    error: str
    suggestions: list[str] = []


def _size(model: BaseModel) -> int:
    return len(model.model_dump_json(exclude_none=True))


def _sig(x: float | None, digits: int = 3) -> float | None:
    """Round to `digits` significant figures, for compact output."""
    if x is None:
        return None
    return float(f"{x:.{digits}g}")


# ---------------------------------------------------------------------------
# search_literature
# ---------------------------------------------------------------------------

# Characters of each passage the model sees; the browser gets the whole passage.
PASSAGE_CHARS = 600
RAGSTACK_TIMEOUT_S = 25.0


class Passage(BaseModel):
    n: int
    citation: str
    doi: str | None = None
    text: str


class SourcesView(BaseModel):
    kind: Literal["sources"] = "sources"
    # Full RAGStack Source objects plus their number `n`, for the result cards.
    # The one view sent whole: there is no REST route to fetch them again.
    sources: list[dict[str, Any]]


class LiteratureResult(BaseModel):
    query: str
    passages: list[Passage]
    view: SourcesView
    note: str | None = None


def _ragstack_client() -> httpx.AsyncClient:
    """A new client per search. Tests replace this to fake RAGStack."""
    return httpx.AsyncClient(timeout=RAGSTACK_TIMEOUT_S)


def _numbered_so_far(ctx: RunContext[None]) -> int:
    """The highest passage number already returned in this conversation.

    Numbers carry on across searches so that [3] means one passage for the whole
    conversation. The browser sends earlier tool outputs back as history.
    """
    top = 0
    for m in ctx.messages:
        if not isinstance(m, ModelRequest):
            continue
        for p in m.parts:
            if isinstance(p, ToolReturnPart) and p.tool_name == "search_literature":
                content = p.content
                if isinstance(content, BaseModel):
                    content = content.model_dump()
                found = content.get("passages") if isinstance(content, dict) else None
                for x in found if isinstance(found, list) else []:
                    if isinstance(x, dict) and isinstance(x.get("n"), int):
                        top = max(top, x["n"])
    return top


def _citation(meta: dict[str, Any], doc_id: str) -> str:
    if meta.get("citation"):
        return str(meta["citation"])
    parts = [meta.get("authors"), f"({meta['year']})" if meta.get("year") else None]
    head = " ".join(str(x) for x in parts if x)
    title = meta.get("title") or doc_id
    return f"{head} {title}".strip()


async def search_literature(
    ctx: RunContext[None], query: str, top_k: int = 8
) -> LiteratureResult | ToolError:
    """Search the LUCID literature corpus (about 13,700 papers on low-dose
    radiation biology) and return the most relevant passages.

    Use for questions about published findings, mechanisms or prior work, and
    to back a claim with a citation. Write `query` as a specific description
    of what you are looking for, not a question to a person. `top_k` is how
    many passages to return, 1 to 15.

    Each passage has a number `n`. Cite passages in your answer by that number
    in brackets, for example [3], right after the claim it supports. Numbers
    carry on across searches in one conversation, so cite the number given.
    Only cite what a passage says; the user sees the passages under your answer.

    Returns `error` if the search service is unavailable.
    """
    s = get_settings()
    if not s.ragstack_base_url:
        return ToolError(error="Literature search is not configured.")
    top_k = max(1, min(15, top_k))
    url = s.ragstack_base_url.rstrip("/") + "/v1/retrieve"
    headers = {"X-API-Key": s.ragstack_api_key} if s.ragstack_api_key else {}
    try:
        async with _ragstack_client() as client:
            res = await client.post(
                url, json={"query": query, "top_k": top_k}, headers=headers
            )
            res.raise_for_status()
            sources: list[dict[str, Any]] = res.json().get("sources") or []
    except (httpx.HTTPError, ValueError) as e:
        logger.warning("search_literature: RAGStack request failed: %s", e)
        return ToolError(error="Literature search is unavailable right now.")

    start = _numbered_so_far(ctx)
    passages: list[Passage] = []
    view: list[dict[str, Any]] = []
    for i, src in enumerate(sources, start=start + 1):
        meta = src.get("metadata") or {}
        text = " ".join(str(src.get("content") or "").split())
        if len(text) > PASSAGE_CHARS:
            text = text[:PASSAGE_CHARS].rsplit(" ", 1)[0] + " …"
        passages.append(
            Passage(
                n=i,
                citation=_citation(meta, str(src.get("doc_id") or "")),
                doi=meta.get("doi") or None,
                text=text,
            )
        )
        view.append({"n": i, **src})
    return LiteratureResult(
        query=query,
        passages=passages,
        view=SourcesView(sources=view),
        note=None if passages else "No passages matched this search.",
    )


# ---------------------------------------------------------------------------
# get_gene_expression
# ---------------------------------------------------------------------------


class ExpressionPoint(BaseModel):
    dose: str | None
    week: int | None
    log2fc: float | None
    padj: float | None


class StudyExpressionSummary(BaseModel):
    study: str
    cell_type: str | None
    dataset_id: str
    comparison: str | None
    doses: list[str]
    weeks: list[int]
    n_rows: int
    n_significant: int
    largest_change: ExpressionPoint | None
    significant_rows: list[ExpressionPoint]
    truncated: int = 0
    note: str | None = None


class ChartFocus(BaseModel):
    """The mark a chart opens on and outlines: the value the answer is most
    likely about. Chosen here from the data, never by the model, so it always
    names a value that exists. Dose codes are the stored ones the charts use
    (dA, A, ...), not the Gy labels the model sees for single-cell data."""

    dataset_id: str | None = None
    dose: str | None = None
    week: int | None = None
    phase: str | None = None


class GeneView(BaseModel):
    kind: Literal["gene"] = "gene"
    gene: str
    datasets: list[str]
    focus: ChartFocus | None = None


class GeneExpressionResult(BaseModel):
    gene: str
    significance: str = f"padj < {SIGNIFICANT}"
    studies: list[StudyExpressionSummary]
    view: GeneView
    note: str | None = None


def _point(r: expression.ExpressionRow) -> ExpressionPoint:
    return ExpressionPoint(
        dose=r.dose,
        week=r.week,
        log2fc=_sig(r.log2FoldChange),
        padj=_sig(r.padj, 2),
    )


# Caveats the model should repeat, by dataset id.
STUDY_NOTES = {
    "rpe1_exp3": (
        "Doses are labelled by their predicted dose rate in mGy/h (0.001 = dA, "
        "0.01 = dB, 0.1 = dC, 1 = dD, 2 = dE), not in Gy, whatever `comparison` says."
    ),
    "rpe1_recovery1": (
        "'week' here is the sampling session S1-S8, not weeks of exposure. "
        "Doses dF-dJ (the second campaign) were compared against the first "
        "campaign's control from a different day; a reanalysis is pending, so "
        "treat dF-dJ results in this study as provisional."
    ),
}


def _is_sig(r: expression.ExpressionRow) -> bool:
    return r.padj is not None and r.padj < SIGNIFICANT


async def _gene_suggestions(gene: str, limit: int = 8) -> list[str]:
    """Genes sharing the longest prefix with `gene` (the explorer's prefix search)."""
    for n in range(len(gene), 1, -1):
        found = await expression.search_genes(q=gene[:n], limit=limit)
        if found.genes:
            return found.genes
    return []


def _gene_focus(results: list[expression.StudyExpressionResult]) -> ChartFocus | None:
    """The significant contrast with the largest fold change, in any study.
    None when nothing is significant: then there is no one value to point at."""
    best: tuple[float, str, expression.ExpressionRow] | None = None
    for s in results:
        for r in s.rows:
            if not _is_sig(r) or r.log2FoldChange is None:
                continue
            size = abs(r.log2FoldChange)
            if best is None or size > best[0]:
                best = (size, s.dataset_id, r)
    if best is None:
        return None
    _, dataset_id, r = best
    return ChartFocus(dataset_id=dataset_id, dose=r.dose, week=r.week)


def _summarise_study(
    s: expression.StudyExpressionResult, cap: int, comparison: str | None
) -> StudyExpressionSummary:
    sig = sorted((r for r in s.rows if _is_sig(r)), key=lambda r: r.padj or 0.0)
    with_fc = [r for r in (sig or s.rows) if r.log2FoldChange is not None]
    largest = max(with_fc, key=lambda r: abs(r.log2FoldChange or 0.0), default=None)
    return StudyExpressionSummary(
        study=s.study_name,
        cell_type=s.cell_type,
        dataset_id=s.dataset_id,
        comparison=comparison,
        doses=sorted({r.dose for r in s.rows if r.dose}),
        weeks=sorted({r.week for r in s.rows if r.week is not None}),
        n_rows=len(s.rows),
        n_significant=len(sig),
        largest_change=_point(largest) if largest else None,
        significant_rows=[_point(r) for r in sig[:cap]],
        truncated=max(0, len(sig) - cap),
        note=STUDY_NOTES.get(s.dataset_id),
    )


async def _comparisons() -> dict[str, str | None]:
    """Dataset id -> what the fold change compares, from the datasets table."""
    studies = await expression.get_studies()
    return {d.dataset_id: d.description for st in studies.studies for d in st.datasets}


async def get_gene_expression(gene: str) -> GeneExpressionResult | ToolError:
    """Bulk RNA-seq differential expression of one gene across every LUCID study.

    Use for questions about how a gene responds to dose or time in bulk data
    (RPE1 experiments 1-3, experiment 4 with CDKN1A knockout and wild-type
    arms and a KO-vs-WT comparison, RPE1 recovery, HUVEC, fibroblasts). Not
    for single-cell data.

    `gene` is an HGNC symbol such as CDKN1A or MDM2; case does not matter.

    Returns, for each study: cell type, dataset id, what the fold change
    compares (`comparison`; usually dosed vs control, but KO vs WT for
    rpe1_ko_vs_wt), the doses and weeks covered, how many dose/week contrasts
    are significant (padj < 0.05), the largest change (among significant
    contrasts if any, else among all), and the most significant rows (log2
    fold change, padj; a padj of 0 is below floating-point range). Dose codes
    (dA-dJ, d0) are dose rates, not doses; experiment 3 labels doses as
    numbers instead. Repeat any study `note`. The user sees the full charts
    alongside your answer, so summarise rather than restating the rows.

    If the gene is unknown, returns `error` and `suggestions`.
    """
    gene = gene.strip()
    try:
        data = await expression.get_gene_all_studies(gene)
    except HTTPException as e:
        try:
            suggestions = await _gene_suggestions(gene)
        except Exception:  # suggestions are best-effort
            suggestions = []
        return ToolError(error=str(e.detail), suggestions=suggestions)
    except RuntimeError as e:  # database missing
        logger.warning("get_gene_expression: %s", e)
        return ToolError(error="The bulk expression database is not available.")

    comparisons = await _comparisons()
    view = GeneView(
        gene=data.gene,
        datasets=[s.dataset_id for s in data.results],
        focus=_gene_focus(data.results),
    )
    if not data.results:
        return GeneExpressionResult(
            gene=data.gene,
            studies=[],
            view=view,
            note="No expression rows for this gene.",
        )

    # Shrink the per-study row cap until the result fits.
    for cap in (MAX_ROWS, 10, 6, 3, 0):
        result = GeneExpressionResult(
            gene=data.gene,
            studies=[
                _summarise_study(s, cap, comparisons.get(s.dataset_id))
                for s in data.results
            ],
            view=view,
        )
        if _size(result) <= MAX_RESULT_CHARS:
            break
    return result


# ---------------------------------------------------------------------------
# get_pathway_scores
# ---------------------------------------------------------------------------

PathwayLibrary = Literal["hallmark", "reactome", "go_bp"]
LIBRARY_NAMES: dict[str, str] = {
    "hallmark": "MSigDB_Hallmark_2020",
    "reactome": "Reactome_2022",
    "go_bp": "GO_Biological_Process_2023",
}
# "Cell Cycle R-HSA-1640170" / "DNA Repair (GO:0006281)" -> the name alone.
_TERM_ID = re.compile(r"\s+(?:R-HSA-\d+|\(GO:\d+\))$")


class PathwayPoint(BaseModel):
    dose: str
    week: int
    nes: float | None
    fdr: float | None


class StudyPathwaySummary(BaseModel):
    study: str
    cell_type: str | None
    dataset_id: str
    comparison: str | None
    n_rows: int
    n_significant: int
    strongest: PathwayPoint | None
    significant_rows: list[PathwayPoint]
    truncated: int = 0
    note: str | None = None


class PathwayView(BaseModel):
    kind: Literal["pathway"] = "pathway"
    term: str
    library: str
    datasets: list[str]
    focus: ChartFocus | None = None


class PathwayScoresResult(BaseModel):
    term: str
    library: str
    significance: str = f"FDR < {SIGNIFICANT}"
    studies: list[StudyPathwaySummary]
    view: PathwayView
    note: str | None = None


def _pathway_point(r: pathway.PathwayRow) -> PathwayPoint:
    return PathwayPoint(dose=r.dose, week=r.week, nes=_sig(r.nes), fdr=_sig(r.fdr, 2))


def _pathway_focus(results: list[pathway.PathwayStudyResult]) -> ChartFocus | None:
    """The significant (FDR) score with the largest |NES|, in any study."""
    best: tuple[float, str, pathway.PathwayRow] | None = None
    for s in results:
        for r in s.rows:
            if r.fdr is None or r.fdr >= SIGNIFICANT or r.nes is None:
                continue
            if best is None or abs(r.nes) > best[0]:
                best = (abs(r.nes), s.dataset_id, r)
    if best is None:
        return None
    _, dataset_id, r = best
    return ChartFocus(dataset_id=dataset_id, dose=r.dose, week=r.week)


def _summarise_pathway_study(
    s: pathway.PathwayStudyResult, cap: int, comparison: str | None
) -> StudyPathwaySummary:
    sig = sorted(
        (r for r in s.rows if r.fdr is not None and r.fdr < SIGNIFICANT),
        key=lambda r: (r.fdr or 0.0, -abs(r.nes or 0.0)),
    )
    with_nes = [r for r in (sig or s.rows) if r.nes is not None]
    strongest = max(with_nes, key=lambda r: abs(r.nes or 0.0), default=None)
    return StudyPathwaySummary(
        study=s.study_name,
        cell_type=s.cell_type,
        dataset_id=s.dataset_id,
        comparison=comparison,
        n_rows=len(s.rows),
        n_significant=len(sig),
        strongest=_pathway_point(strongest) if strongest else None,
        significant_rows=[_pathway_point(r) for r in sig[:cap]],
        truncated=max(0, len(sig) - cap),
        note=STUDY_NOTES.get(s.dataset_id),
    )


async def _resolve_pathway(term: str, library: str) -> tuple[str | None, list[str]]:
    """(term to use, suggestions). Uses a stored name when exactly one term
    matches `term` with its R-HSA / GO id ignored; otherwise suggests names."""
    found = await pathway.search_pathways(
        library=library, q=term, limit=pathway.BROWSE_LIMIT
    )
    want = term.strip().lower()
    same = [t for t in found.terms if _TERM_ID.sub("", t).lower() == want]
    if len(same) == 1:
        return same[0], []
    if found.terms:
        return None, found.terms[:10]
    db = await pathway.get_db()
    async with db.execute("SELECT term FROM terms WHERE library = ?", (library,)) as c:
        names = [row["term"] async for row in c]
    bare = {_TERM_ID.sub("", t).lower(): t for t in names}
    close = difflib.get_close_matches(want, list(bare), n=10, cutoff=0.6)
    return None, [bare[k] for k in close]


async def get_pathway_scores(
    term: str, library: PathwayLibrary = "hallmark"
) -> PathwayScoresResult | ToolError:
    """Pathway enrichment (GSEA prerank NES and FDR) of one pathway across every
    LUCID bulk RNA-seq study, by dose and week.

    Use for questions about how a pathway or process responds to dose or time
    in the bulk data. Not for single-cell data.

    `library` is "hallmark" (50 MSigDB Hallmark sets, e.g. "p53 Pathway",
    "TNF-alpha Signaling via NF-kB", "Interferon Gamma Response"), "reactome"
    (e.g. "Cell Cycle Checkpoints") or "go_bp" (GO Biological Process, e.g.
    "DNA Repair"). Reactome and GO names may be given without their R-HSA or GO
    id. Prefer hallmark unless the user names a finer process.

    Returns, for each study: what the comparison is, how many dose/week cells
    are significant (FDR < 0.05), the strongest NES (positive = pathway up,
    negative = down), and the most significant rows. Dose codes (dA-dJ, d0) are
    dose rates, not doses. Repeat any study `note`. The user sees the charts,
    so summarise rather than restating the rows.

    If the term is not found, returns `error` and `suggestions` (exact names to
    retry with).
    """
    lib = LIBRARY_NAMES.get(library, library)
    try:
        try:
            data = await pathway.get_pathway_all_studies(term.strip(), library=lib)
        except HTTPException as e:
            if e.status_code != 404:
                return ToolError(error=str(e.detail), suggestions=list(LIBRARY_NAMES))
            resolved, suggestions = await _resolve_pathway(term, lib)
            if resolved is None:
                return ToolError(
                    error=f"Pathway '{term}' not found in {library}",
                    suggestions=suggestions,
                )
            data = await pathway.get_pathway_all_studies(resolved, library=lib)
        comparisons = await _comparisons()
    except RuntimeError as e:  # a database is missing
        logger.warning("get_pathway_scores: %s", e)
        return ToolError(error="The pathway database is not available.")

    view = PathwayView(
        term=data.term,
        library=lib,
        datasets=[s.dataset_id for s in data.results],
        focus=_pathway_focus(data.results),
    )
    for cap in (MAX_ROWS, 10, 6, 3, 0):
        result = PathwayScoresResult(
            term=data.term,
            library=library,
            studies=[
                _summarise_pathway_study(s, cap, comparisons.get(s.dataset_id))
                for s in data.results
            ],
            view=view,
            note=None if data.results else "No scores for this pathway.",
        )
        if _size(result) <= MAX_RESULT_CHARS:
            break
    return result


# ---------------------------------------------------------------------------
# get_scrna_gene, get_scrna_pathway
# ---------------------------------------------------------------------------

# Dose labels as the Single Cell page shows them (frontend/src/lib/scrna.ts).
SCRNA_DOSE_GY = {"0": "0 Gy", "A": "0.003 Gy", "B": "0.03 Gy", "C": "0.3 Gy"}
SCRNA_DESIGN = (
    "RPE1 Experiment 4, PARSE 3' single-cell RNA-seq at week 9. Every row is "
    "CDKN1A knockout versus wild type at the same dose and cell-cycle phase "
    "(positive = higher in KO), not dosed versus control. KO versus WT exists at "
    "0, 0.003, 0.03 and 0.3 Gy only: the wild-type cultures at 3 and 6 Gy had "
    "become knockout. The site reports the knockout effect is nearly the same at "
    "every dose, including unirradiated, so a difference here is mainly genotype. "
    "These data do not compare irradiated with unirradiated cells, so they do not "
    "measure a dose response."
)


class ScrnaGenePoint(BaseModel):
    dose: str
    phase: str
    log2fc_ko_vs_wt: float | None
    pct_ko: float | None
    pct_wt: float | None
    padj: float | None


def _scrna_gene_focus(rows: list[scrna.GeneRow]) -> ChartFocus | None:
    """The largest KO-vs-WT difference. Not filtered by padj: the site warns
    that those p-values treat cells as replicates (SCRNA_CAVEAT)."""
    with_fc = [r for r in rows if r.avg_log2fc is not None]
    top = max(with_fc, key=lambda r: abs(r.avg_log2fc or 0.0), default=None)
    return ChartFocus(dose=top.dose, phase=top.phase) if top else None


class ScrnaGeneView(BaseModel):
    kind: Literal["scrna_gene"] = "scrna_gene"
    gene: str
    focus: ChartFocus | None = None


class ScrnaGeneResult(BaseModel):
    gene: str
    n_significant: int
    rows: list[ScrnaGenePoint]
    not_reported: list[str]
    view: ScrnaGeneView
    design: str = SCRNA_DESIGN
    note: str = SCRNA_CAVEAT


async def get_scrna_gene(gene: str) -> ScrnaGeneResult | ToolError:
    """Single-cell KO-versus-WT differential expression of one gene in RPE1
    Experiment 4 (week 9), by dose and cell-cycle phase (G1, S, G2M).

    Use only for single-cell questions; get_gene_expression covers the bulk
    data. Every value is CDKN1A knockout versus wild type at the same dose, not
    dosed versus control. Doses are 0, 0.003, 0.03 and 0.3 Gy.

    Returns each dose and phase with the log2 fold change (KO vs WT), the
    fraction of KO and WT cells expressing the gene, and padj (significant
    first), plus the contrasts not reported for this gene. Read `design` before
    interpreting. Asked for a dose response, say the single-cell data does not
    measure one, not that there is none. Repeat the `note` in your own words:
    these results are provisional.

    If the gene is unknown, returns `error` and `suggestions`.
    """
    gene = gene.strip()
    try:
        try:
            data = await scrna.get_gene(gene)
        except HTTPException as e:
            suggestions: list[str] = []
            for n in range(len(gene), 1, -1):
                found = await scrna.search_genes(q=gene[:n], limit=8)
                if found.genes:
                    suggestions = found.genes
                    break
            return ToolError(error=str(e.detail), suggestions=suggestions)
    except RuntimeError as e:
        logger.warning("get_scrna_gene: %s", e)
        return ToolError(error="The single-cell database is not available.")

    rows = sorted(
        data.rows,
        key=lambda r: (
            not (r.p_val_adj is not None and r.p_val_adj < SIGNIFICANT),
            r.p_val_adj if r.p_val_adj is not None else 1.0,
        ),
    )
    return ScrnaGeneResult(
        gene=data.gene,
        n_significant=sum(
            r.p_val_adj is not None and r.p_val_adj < SIGNIFICANT for r in rows
        ),
        rows=[
            ScrnaGenePoint(
                dose=SCRNA_DOSE_GY.get(r.dose, r.dose),
                phase=r.phase,
                log2fc_ko_vs_wt=_sig(r.avg_log2fc),
                pct_ko=_sig(r.pct_ko, 2),
                pct_wt=_sig(r.pct_wt, 2),
                padj=_sig(r.p_val_adj, 2),
            )
            for r in rows
        ],
        not_reported=[
            f"{SCRNA_DOSE_GY.get(a.dose, a.dose)} {a.phase}" for a in data.absent
        ],
        view=ScrnaGeneView(gene=data.gene, focus=_scrna_gene_focus(data.rows)),
    )


ScrnaCollection = Literal["hallmark", "reactome", "go_bp"]


def _scrna_key(text: str, collection: str) -> str:
    """A gene-set name with its prefix dropped and case and separators folded."""
    t = text.strip().upper()
    prefix = scrna._PREFIX.get(collection, "")
    if t.startswith(prefix):
        t = t[len(prefix) :]
    return re.sub(r"[^A-Z0-9]+", "", t)


class ScrnaPathwayPoint(BaseModel):
    dose: str
    phase: str
    nes: float | None
    padj: float | None


class ScrnaPathwayView(BaseModel):
    kind: Literal["scrna_pathway"] = "scrna_pathway"
    pathway: str
    collection: str
    focus: ChartFocus | None = None


def _scrna_pathway_focus(rows: list[scrna.PathwayRow]) -> ChartFocus | None:
    """The significant score with the largest |NES|."""
    sig = [
        r
        for r in rows
        if r.nes is not None and r.padj is not None and r.padj < SIGNIFICANT
    ]
    top = max(sig, key=lambda r: abs(r.nes or 0.0), default=None)
    return ChartFocus(dose=top.dose, phase=top.phase) if top else None


class ScrnaPathwayResult(BaseModel):
    pathway: str
    label: str
    collection: str
    n_significant: int
    rows: list[ScrnaPathwayPoint]
    view: ScrnaPathwayView
    design: str = SCRNA_DESIGN
    note: str = SCRNA_CAVEAT


async def _resolve_scrna_pathway(
    pathway_name: str, collection: str
) -> tuple[str | None, list[str]]:
    """(stored gene-set id, suggestions)."""
    want = _scrna_key(pathway_name, collection)
    found = await scrna.search_pathways(
        collection=collection,
        source="contrast",
        q=pathway_name,
        limit=scrna.BROWSE_LIMIT,
    )
    ids = [t.pathway for t in found.terms]
    if not ids:
        db = await scrna.get_db()
        async with db.execute(
            "SELECT pathway FROM pathway_terms WHERE source = ? AND collection = ?",
            ("contrast", collection),
        ) as c:
            ids = [row["pathway"] async for row in c]
    by_key = {_scrna_key(i, collection): i for i in ids}
    if want in by_key:
        return by_key[want], []
    if len(found.terms) == 1:
        return found.terms[0].pathway, []
    if found.terms:
        return None, ids[:10]
    close = difflib.get_close_matches(want, list(by_key), n=10, cutoff=0.6)
    return None, [by_key[k] for k in close]


async def get_scrna_pathway(
    pathway_name: str, collection: ScrnaCollection = "hallmark"
) -> ScrnaPathwayResult | ToolError:
    """Single-cell gene-set enrichment (GSEA NES) of one pathway in RPE1
    Experiment 4 (week 9), KO versus WT, by dose and cell-cycle phase.

    Use only for single-cell questions; get_pathway_scores covers the bulk
    data. `collection` is "hallmark" (MSigDB Hallmark, e.g. "P53 PATHWAY",
    "E2F TARGETS", "TNFA SIGNALING VIA NFKB"), "reactome" or "go_bp". Names
    are matched ignoring case, spaces and underscores, with or without the
    HALLMARK_ / REACTOME_ / GOBP_ prefix.

    Returns NES (positive = higher in KO than WT) and padj for each dose (0,
    0.003, 0.03, 0.3 Gy) and phase. Read `design` before interpreting: these
    compare genotypes, not doses. Asked for a dose response, say the
    single-cell data does not measure one, not that there is none. Repeat the
    `note` in your own words: these results are provisional.

    If the pathway is not found, returns `error` and `suggestions` (stored ids
    to retry with).
    """
    try:
        pid, suggestions = await _resolve_scrna_pathway(pathway_name, collection)
        if pid is None:
            return ToolError(
                error=f"Pathway '{pathway_name}' not found in single-cell {collection}",
                suggestions=suggestions,
            )
        data = await scrna.get_pathway(pid, collection=collection, source="contrast")
    except HTTPException as e:
        return ToolError(error=str(e.detail), suggestions=list(scrna.COLLECTIONS))
    except RuntimeError as e:
        logger.warning("get_scrna_pathway: %s", e)
        return ToolError(error="The single-cell database is not available.")

    return ScrnaPathwayResult(
        pathway=data.pathway,
        label=data.label,
        collection=collection,
        n_significant=sum(
            r.padj is not None and r.padj < SIGNIFICANT for r in data.rows
        ),
        rows=[
            ScrnaPathwayPoint(
                dose=SCRNA_DOSE_GY.get(r.dose, r.dose),
                phase=r.phase,
                nes=_sig(r.nes),
                padj=_sig(r.padj, 2),
            )
            for r in data.rows
        ],
        view=ScrnaPathwayView(
            pathway=data.pathway,
            collection=collection,
            focus=_scrna_pathway_focus(data.rows),
        ),
    )


# ---------------------------------------------------------------------------
# get_mutations
# ---------------------------------------------------------------------------

MUTATIONS_DESIGN = (
    "RPE1 whole-genome DNA sequencing, four experiments. Each count is SNPs, "
    "indels or large indels in one library that are absent from the unirradiated "
    "(d0) control libraries: five controls in experiments 1 and 2, three in 3 and "
    "4. Experiment 4 is the genotype-matched call set, with CDKN1A knockout (KO) "
    "and wild-type (WT) arms; experiments 1 to 3 have no genotype split. "
    "Structural variants are not counted. The low dose codes, including dF and dH, "
    "were poorly delivered. Experiment 3 doses are numeric labels as recorded. "
    "The radiation comparison is between doses at the same week; counts that "
    "rise with week can also reflect time in culture, so a rise over time alone "
    "does not show a radiation effect."
)
CONTAMINATED_NOTE = (
    "Filename says wild type, but the library is knockout at the CDKN1A nick and "
    "was called against knockout controls, so it is not a wild-type sample."
)


class MutationGroup(BaseModel):
    experiment: int
    genotype: str | None  # experiment 4 only
    dose: str
    week: int
    n_libraries: int
    mean_snp: float
    mean_indel: float
    mean_large_indel: float
    # Per library, as (snp, indel, large indel).
    libraries: list[tuple[int, int, int]]


class ExcludedLibrary(BaseModel):
    experiment: int
    sample: str
    dose: str
    week: int
    snp: int | None = None
    indel: int | None = None
    reason: str


class MutationsView(BaseModel):
    kind: Literal["mutations"] = "mutations"
    experiment: int | None


class MutationsResult(BaseModel):
    experiments: list[int]
    groups: list[MutationGroup]
    excluded: list[ExcludedLibrary]
    view: MutationsView
    design: str = MUTATIONS_DESIGN


def _blank_is_none(v: object) -> object:
    """The model sometimes sends "" or "all" for an omitted optional argument."""
    if isinstance(v, str) and v.strip().lower() in ("", "all", "none", "null"):
        return None
    return v


OptionalExperiment = Annotated[int | None, BeforeValidator(_blank_is_none)]


def _mean(xs: list[int]) -> float:
    return round(sum(xs) / len(xs), 1) if xs else 0.0


async def get_mutations(
    experiment: OptionalExperiment = None,
) -> MutationsResult | ToolError:
    """DNA mutation counts (SNPs, indels, large indels) in irradiated RPE1
    libraries, by experiment, dose and week, from whole-genome sequencing.

    Use for questions about mutation burden or whether radiation increased
    point mutations. `experiment` is 1, 2, 3 or 4, or omit it for all four.

    Returns one group per experiment, genotype (experiment 4 only), dose and
    week: the number of libraries, mean counts and each library's counts.
    `excluded` lists libraries left out of the groups and why (contaminated or
    missing). Read `design` before interpreting: counts are variants absent
    from the unirradiated controls, so there is no separate control bar. To
    say radiation changed the counts, compare doses at the same week; do not
    attribute a rise over weeks to radiation on its own.
    The user sees the chart, so summarise rather than restating the rows.
    """
    if experiment is not None and experiment not in (1, 2, 3, 4):
        return ToolError(
            error="experiment must be 1, 2, 3 or 4", suggestions=["1", "2", "3", "4"]
        )
    try:
        data = mutations.load_response()
    except HTTPException as e:
        return ToolError(error=str(e.detail))

    libs = [lib for lib in data.libraries if experiment in (None, lib.experiment)]
    groups: dict[tuple[int, str | None, str, int], list[mutations.MutationLibrary]] = {}
    excluded: list[ExcludedLibrary] = []
    for lib in libs:
        if lib.contaminated:
            excluded.append(
                ExcludedLibrary(
                    experiment=lib.experiment,
                    sample=lib.sample,
                    dose=lib.dose,
                    week=lib.week,
                    snp=lib.n_snp,
                    indel=lib.n_indel,
                    reason=CONTAMINATED_NOTE,
                )
            )
            continue
        genotype = lib.genotype if lib.experiment == 4 else None
        groups.setdefault((lib.experiment, genotype, lib.dose, lib.week), []).append(
            lib
        )
    excluded += [
        ExcludedLibrary(
            experiment=m.experiment,
            sample=m.sample,
            dose=m.dose,
            week=m.week,
            reason=m.reason,
        )
        for m in data.missing
        if experiment in (None, m.experiment)
    ]

    out = [
        MutationGroup(
            experiment=exp,
            genotype=genotype,
            dose=dose,
            week=week,
            n_libraries=len(rows),
            mean_snp=_mean([r.n_snp for r in rows]),
            mean_indel=_mean([r.n_indel for r in rows]),
            mean_large_indel=_mean([r.n_large_indel for r in rows]),
            libraries=[(r.n_snp, r.n_indel, r.n_large_indel) for r in rows],
        )
        for (exp, genotype, dose, week), rows in sorted(
            groups.items(),
            key=lambda kv: (kv[0][0], kv[0][1] or "", kv[0][3], kv[0][2]),
        )
    ]
    return MutationsResult(
        experiments=sorted({g.experiment for g in out}),
        groups=out,
        excluded=excluded,
        view=MutationsView(experiment=experiment),
    )


# ---------------------------------------------------------------------------
# get_hypothesis
# ---------------------------------------------------------------------------

TYPE_NAMES = {
    "aim": "Aim",
    "phyp": "Proposal hypothesis",
    "hyp": "Mechanistic hypothesis",
    "ghyp": "Granular hypothesis",
    "orq": "Open problem",
}
# Groups of granular hypotheses are shown as a count plus the top few.
GRANULAR_SHOWN = 5
CONFIDENCE_RANK = {"high": 0, "medium": 1, "low": 2}
MAX_DETAIL_CHARS = 1500

_json_cache: dict[Path, tuple[float, Any]] = {}


def _load_json(path: Path) -> Any:
    """Parse a JSON file, re-reading it only when its mtime changes."""
    mtime = path.stat().st_mtime
    hit = _json_cache.get(path)
    if hit and hit[0] == mtime:
        return hit[1]
    data = json.loads(path.read_text())
    _json_cache[path] = (mtime, data)
    return data


class _Graph:
    def __init__(self, data: dict[str, Any]) -> None:
        self.nodes: list[dict[str, Any]] = data["nodes"]
        self.by_id: dict[str, dict[str, Any]] = {n["id"]: n for n in self.nodes}
        self.adj: dict[str, list[tuple[dict[str, Any], str, bool]]] = {
            n["id"]: [] for n in self.nodes
        }
        for e in data["edges"]:
            self.adj.get(e["source"], []).append((e, e["target"], True))
            self.adj.get(e["target"], []).append((e, e["source"], False))

    def linked(self, nid: str, etype: str, out: bool) -> list[dict[str, Any]]:
        return [
            self.by_id[other]
            for e, other, o in self.adj.get(nid, [])
            if e["type"] == etype and o == out
        ]

    def aim_of(self, phyp: str) -> dict[str, Any] | None:
        aims = self.linked(phyp, "has_hypothesis", False)
        return aims[0] if aims else None

    def rivals_of(self, phyp: str) -> list[dict[str, Any]]:
        aim = self.aim_of(phyp)
        if not aim:
            return []
        return [
            n for n in self.linked(aim["id"], "has_hypothesis", True) if n["id"] != phyp
        ]

    def groups_for(self, nid: str) -> list[tuple[str, str, list[dict[str, Any]]]]:
        """(key, label, nodes), in the same groups and order as groupsFor in
        frontend/src/lib/hypotheses.ts."""
        n = self.by_id[nid]
        out: list[tuple[str, str, list[dict[str, Any]]]] = []

        def add(key: str, label: str, nodes: list[dict[str, Any]]) -> None:
            if nodes:
                out.append((key, label, nodes))

        t = n["type"]
        if t == "aim":
            add("phyp", "Rival hypotheses", self.linked(nid, "has_hypothesis", True))
            add("orq", "Operationalizes", self.linked(nid, "operationalizes", True))
        elif t == "phyp":
            aim = self.aim_of(nid)
            add("aim", "Aim", [aim] if aim else [])
            add("rivals", "Rivals", self.rivals_of(nid))
            add("maps", "Maps to", self.linked(nid, "maps_to", True))
            add("ghyp", "Granular hypotheses", self.linked(nid, "classifies", True))
        elif t == "orq":
            add("aim", "Aims", self.linked(nid, "operationalizes", False))
            add("phyp", "Proposal hypotheses", self.linked(nid, "maps_to", False))
            add("hyp", "Mechanistic hypotheses", self.linked(nid, "proposes", True))
            related: dict[str, dict[str, Any]] = {}
            for etype in ("stack", "meta"):
                for out_ in (True, False):
                    for r in self.linked(nid, etype, out_):
                        related.setdefault(r["id"], r)
            add("related", "Related problems", list(related.values()))
        elif t == "hyp":
            add("orq", "Proposed by", self.linked(nid, "proposes", False))
            add("phyp", "Proposal hypotheses", self.linked(nid, "maps_to", False))
        elif t == "ghyp":
            parents = self.linked(nid, "classifies", False)
            add("phyp", "Classified under", parents)
            if parents:
                siblings = [
                    x
                    for x in self.linked(parents[0]["id"], "classifies", True)
                    if x["id"] != nid
                ]
                add("siblings", "Same classification", siblings)
        return out


def _code(n: dict[str, Any]) -> str | None:
    """ "H1b · Overdispersion ..." -> "H1b"; None when the label has no code."""
    label: str = n["label"]
    i = label.find(" · ")
    return label[:i] if i > 0 else None


def _resolve(
    g: _Graph, query: str, mechanistic: bool = False
) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    """(node, other match) for an id or label code: h1b-p, H1b, P5, p5, Aim 1, A1.

    "h1a" to "h3c" are both mechanistic hypothesis ids and, in any case, proposal
    hypothesis codes (H1a ...). The model does not keep case, so a bare code
    gives the proposal hypothesis, with the mechanistic one as the other match,
    unless `mechanistic` asks for that one.
    """
    q = query.strip()
    ql = q.lower()
    compact = ql.replace(" ", "")
    exact = g.by_id.get(q) or g.by_id.get(ql) or g.by_id.get(compact)
    if mechanistic:
        return (exact if exact and exact["type"] == "hyp" else None), None
    by_code = next(
        (
            n
            for n in g.nodes
            if (code := _code(n))
            and (code.lower() == ql or code.lower().replace(" ", "") == compact)
        ),
        None,
    )
    if by_code and exact and by_code is not exact:
        return by_code, exact
    if exact or by_code:
        return exact or by_code, None
    # "A1" is the short code for "Aim 1", as on the map.
    if len(compact) >= 2 and compact[0] == "a" and compact[1:].isdigit():
        return g.by_id.get(f"aim{compact[1:]}"), None
    return None, None


def _hypothesis_suggestions(g: _Graph, query: str, limit: int = 8) -> list[str]:
    keys: dict[str, str] = {}
    for n in g.nodes:
        if n["type"] == "ghyp":
            continue
        keys[n["id"].lower()] = n["id"]
        code = _code(n)
        if code:
            keys[code.lower()] = n["id"]
    ql = query.strip().lower()
    ids = [
        keys[k] for k in difflib.get_close_matches(ql, list(keys), n=limit, cutoff=0.5)
    ]
    ids += [v for k, v in keys.items() if ql and ql in k]
    seen: dict[str, None] = dict.fromkeys(ids)
    return [f"{i} ({g.by_id[i]['label']})" for i in list(seen)[:limit]]


class NodeRef(BaseModel):
    id: str
    label: str
    confidence: str | None = None


class NeighbourGroup(BaseModel):
    group: str
    count: int
    nodes: list[NodeRef]


class ExperimentEvidence(BaseModel):
    slug: str
    title: str
    status: str | None = None


class ChartEvidence(BaseModel):
    kind: str
    gene: str | None = None
    term: str | None = None
    library: str | None = None
    datasets: list[str] | None = None
    note: str | None = None


class HypothesisView(BaseModel):
    kind: Literal["hypothesis"] = "hypothesis"
    id: str


class OtherMatch(BaseModel):
    id: str
    type: str
    label: str
    blurb: str | None = None


class HypothesisResult(BaseModel):
    id: str
    type: str
    label: str
    blurb: str | None = None
    decisive_test: str | None = None
    pruned_if: str | None = None
    detail: list[str] = []
    confidence: str | None = None
    rationale: str | None = None
    neighbours: list[NeighbourGroup]
    curated_experiments: list[ExperimentEvidence]
    curated_charts: list[ChartEvidence]
    also_matches: OtherMatch | None = None
    view: HypothesisView
    note: str | None = None


def _ref(n: dict[str, Any]) -> NodeRef:
    return NodeRef(id=n["id"], label=n["label"], confidence=n.get("confidence"))


def _granular_top(nodes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return sorted(
        nodes,
        key=lambda n: (
            CONFIDENCE_RANK.get(n.get("confidence") or "", 3),
            -(n.get("occurrences") or 0),
        ),
    )[:GRANULAR_SHOWN]


def _curated(hid: str) -> tuple[list[ExperimentEvidence], list[ChartEvidence]]:
    experiments: list[ExperimentEvidence] = []
    if EXPERIMENTS_JSON.exists():
        data = _load_json(EXPERIMENTS_JSON)
        for e in data.get("experiments", []):
            if hid in (e.get("hypotheses") or []):
                experiments.append(
                    ExperimentEvidence(
                        slug=e["slug"], title=e["title"], status=e.get("status")
                    )
                )
    charts: list[ChartEvidence] = []
    if PINS_JSON.exists():
        for p in _load_json(PINS_JSON):
            if p.get("hypothesis") == hid:
                charts.append(
                    ChartEvidence(**{k: v for k, v in p.items() if k != "hypothesis"})
                )
    return experiments, charts


async def get_hypothesis(
    id: str,  # noqa: A002 - the model sees this name
    mechanistic: bool = False,
) -> HypothesisResult | ToolError:
    """One node of the LUCID hypothesis network: an aim, proposal hypothesis,
    mechanistic hypothesis, granular hypothesis or open problem.

    `id` is a node id or its label code: "h1b-p" or "H1b" for a proposal
    hypothesis, "p5" or "P5" for an open problem, "aim1" or "Aim 1" for an aim.
    Codes "h1a" to "h3c" name both a proposal hypothesis (H1a ...) and a
    mechanistic hypothesis: a bare code returns the proposal hypothesis and
    names the mechanistic one in `also_matches`. Pass mechanistic=true to get
    the mechanistic hypothesis with that id instead.

    Returns the label, blurb, decisive test and pruning rule (proposal
    hypotheses), its neighbours grouped as on the site's hypothesis page
    (granular hypotheses as a count plus the highest-confidence few), and the
    evidence curated for it on the site: linked experiment posts and pinned
    charts. The site does not infer support: an empty evidence list means
    nothing has been curated, not that the hypothesis lacks support. Never
    declare a hypothesis supported or refuted yourself.

    If the id is unknown, returns `error` and `suggestions`.
    """
    try:
        g = _Graph(_load_json(HYPOTHESES_JSON))
    except FileNotFoundError:
        return ToolError(
            error="The hypothesis network (hypotheses.json) is not available."
        )

    n, other = _resolve(g, id, mechanistic)
    if n is None:
        return ToolError(
            error=f"No hypothesis with id '{id}'",
            suggestions=_hypothesis_suggestions(g, id),
        )
    nid = n["id"]

    decisive = pruned = None
    rest: list[str] = []
    for d in n.get("detail") or []:
        head, _, tail = d.partition(":")
        if head.strip().lower() == "decisive test":
            decisive = tail.strip()
        elif head.strip().lower() == "pruned if":
            pruned = tail.strip()
        else:
            rest.append(d)
    detail: list[str] = []
    used = 0
    for d in rest:
        if used + len(d) > MAX_DETAIL_CHARS:
            detail.append(d[: max(0, MAX_DETAIL_CHARS - used)].rstrip() + " …")
            break
        detail.append(d)
        used += len(d)

    groups: list[NeighbourGroup] = []
    for key, label, nodes in g.groups_for(nid):
        granular = key == "ghyp" or key == "siblings"
        shown = _granular_top(nodes) if granular else nodes
        groups.append(
            NeighbourGroup(
                group=label, count=len(nodes), nodes=[_ref(x) for x in shown]
            )
        )

    experiments, charts = _curated(nid)
    note = None
    if not experiments and not charts:
        note = (
            "No experiments or charts are curated as evidence for this node on the "
            "site. That says nothing about whether it is supported."
        )

    return HypothesisResult(
        id=nid,
        type=TYPE_NAMES.get(n["type"], n["type"]),
        label=n["label"],
        blurb=n.get("blurb") or None,
        decisive_test=decisive,
        pruned_if=pruned,
        detail=detail,
        confidence=n.get("confidence"),
        rationale=n.get("rationale"),
        neighbours=groups,
        curated_experiments=experiments,
        curated_charts=charts,
        also_matches=(
            OtherMatch(
                id=other["id"],
                type=TYPE_NAMES.get(other["type"], other["type"]),
                label=other["label"],
                blurb=other.get("blurb") or None,
            )
            if other
            else None
        ),
        view=HypothesisView(id=nid),
        note=note,
    )


# ---------------------------------------------------------------------------
# list_hypotheses
# ---------------------------------------------------------------------------

LIST_BLURB_CHARS = 160


class HypothesisEntry(BaseModel):
    id: str
    label: str
    blurb: str | None = None
    aim: str | None = None  # proposal hypotheses: the aim's id
    rivals: list[str] | None = None  # proposal hypotheses: rival ids


class HypothesisListResult(BaseModel):
    aims: list[HypothesisEntry] = []
    proposal_hypotheses: list[HypothesisEntry] = []
    open_problems: list[HypothesisEntry] = []
    mechanistic_hypotheses: list[HypothesisEntry] = []
    granular_count: int
    view: None = None
    note: str | None = None


def _short(text: str | None, limit: int = LIST_BLURB_CHARS) -> str | None:
    if not text:
        return None
    if len(text) <= limit:
        return text
    return text[:limit].rsplit(" ", 1)[0] + " …"


async def list_hypotheses(
    type: Literal["aim", "phyp", "orq", "mechanistic", "all"] = "all",  # noqa: A002
) -> HypothesisListResult | ToolError:
    """List the LUCID hypothesis network: the 3 aims, the 13 proposal
    hypotheses (H1a-H3d, each under one aim, with its rivals), the 10 open
    problems (P1-P10) and the mechanistic hypotheses.

    Use to find which hypothesis a question is about, or to answer questions
    about the program's structure. Call get_hypothesis for one node's decisive
    test, neighbours and curated evidence.

    `type`: "aim", "phyp" (proposal hypotheses), "orq" (open problems),
    "mechanistic", or "all". With "all", mechanistic hypotheses are listed by
    id and label only, and proposal hypotheses carry their aim but not their
    rivals (rivals are the other proposal hypotheses under the same aim), and
    blurbs are shorter. Granular hypotheses (about 90, mined from the
    literature) are only counted; reach them through get_hypothesis.
    """
    try:
        g = _Graph(_load_json(HYPOTHESES_JSON))
    except FileNotFoundError:
        return ToolError(
            error="The hypothesis network (hypotheses.json) is not available."
        )

    def entries(t: str, blurbs: bool = True) -> list[HypothesisEntry]:
        out = []
        for n in g.nodes:
            if n["type"] != t:
                continue
            e = HypothesisEntry(
                id=n["id"],
                label=n["label"],
                blurb=_short(n.get("blurb"), 120 if type == "all" else LIST_BLURB_CHARS)
                if blurbs
                else None,
            )
            if t == "phyp":
                aim = g.aim_of(n["id"])
                e.aim = aim["id"] if aim else None
                if type == "phyp":  # under "all", rivals = the same aim
                    e.rivals = [r["id"] for r in g.rivals_of(n["id"])]
            out.append(e)
        return out

    want = {type} if type != "all" else {"aim", "phyp", "orq", "mechanistic"}
    return HypothesisListResult(
        aims=entries("aim") if "aim" in want else [],
        proposal_hypotheses=entries("phyp") if "phyp" in want else [],
        open_problems=entries("orq") if "orq" in want else [],
        mechanistic_hypotheses=(
            entries("hyp", blurbs=type == "mechanistic")
            if "mechanistic" in want
            else []
        ),
        granular_count=sum(n["type"] == "ghyp" for n in g.nodes),
    )


# ---------------------------------------------------------------------------
# list_experiments, get_experiment
# ---------------------------------------------------------------------------

POSTS_DIR = REPO_ROOT / "frontend" / "src" / "experiments" / "posts"
POST_CHARS = 6000
# remark-directive lines: "::dose-rates", "::cellpainting-dose{plate=P3}", ":::".
_DIRECTIVE = re.compile(r"^\s*:{2,}[\w-]*(\{[^}]*\})?\s*$")

RECOVERY_NOTE = (
    "Recovery Analysis 2 has open problems: the second-campaign (dF-dJ) "
    "differential expression used the first campaign's control from a different "
    "day, and the duplicate d0_hrad control libraries were dropped by a sample-id "
    "bug. A reanalysis is pending, so findings drawn from it are provisional."
)
RPE1_EXP1_NOTE = (
    "RPE1 Experiment 1 uses technical libraries and longitudinal weekly "
    "collections, but its per-week pydeseq2 contrasts do not model longitudinal "
    "structure. The week-4 DE peak is mainly control-associated and awaits "
    "scientist review. DNA is intentionally sparse (d0/dE at W1/W4/W9, W4 R1 "
    "only); no unified mutation-burden readout is established."
)
EXPERIMENT_NOTES = {
    "rpe1-exp1": RPE1_EXP1_NOTE,
    "rpe1-recovery": RECOVERY_NOTE,
    "recovery-vs-irradiation": RECOVERY_NOTE,
}


def _experiments_data() -> dict[str, Any] | None:
    if not EXPERIMENTS_JSON.exists():
        return None
    data: dict[str, Any] = _load_json(EXPERIMENTS_JSON)
    return data


class ExperimentEntry(BaseModel):
    slug: str
    title: str
    group: str
    status: str
    summary: str
    cell_line: str
    design: str
    doses: list[str]
    timepoints: str
    assays: list[str]
    dataset_ids: list[str]
    hypotheses: list[str] = []
    pages: list[str] = []
    has_post: bool
    note: str | None = None


class DoseRate(BaseModel):
    code: str
    predicted_mgy_h: str
    measured_mgy_h: str


class ExperimentListResult(BaseModel):
    experiments: list[ExperimentEntry]
    dose_rates: list[DoseRate]
    experiment3_labels: dict[str, str]
    view: None = None
    note: str | None = None


def _post_path(slug: str, page: str | None) -> Path:
    return POSTS_DIR / slug / f"{page}.md" if page else POSTS_DIR / f"{slug}.md"


def _entry(e: dict[str, Any]) -> ExperimentEntry:
    return ExperimentEntry(
        slug=e["slug"],
        title=e["title"],
        group=e["group"],
        status=e["status"],
        summary=e["summary"],
        cell_line=e["cellLine"],
        design=e["design"],
        doses=e["doses"],
        timepoints=e["timepoints"],
        assays=e["assays"],
        dataset_ids=e["datasetIds"],
        hypotheses=e.get("hypotheses") or [],
        pages=[f"{p['slug']} ({p['status']})" for p in e.get("pages") or []],
        has_post=_post_path(e["slug"], None).exists(),
        note=EXPERIMENT_NOTES.get(e["slug"]),
    )


OptionalStatus = Annotated[
    Literal["stub", "draft", "published"] | None, BeforeValidator(_blank_is_none)
]


async def list_experiments(
    status: OptionalStatus = None,
) -> ExperimentListResult | ToolError:
    """The LUCID experiments and analyses posted on the site, plus the dose-rate
    table for every dose code.

    Use to find which experiment a question is about, to get its design,
    doses, timepoints, assays and expression dataset ids, and to translate dose
    codes into dose rates. Report a dose code with its rates, for example
    "dD (1 mGy/h predicted, 1.47 measured)". Experiment 3 labels doses by
    predicted rate; `experiment3_labels` maps each label to its code.

    Each experiment's `status` is "stub" (no write-up yet), "draft" (being
    written) or "published"; say so when citing a stub or draft. `has_post`
    tells whether get_experiment has a write-up to read. Pass `status` only to
    list experiments with that status; omit it to list all. Repeat any `note`.
    """
    data = _experiments_data()
    if data is None:
        return ToolError(
            error="The experiment registry (experiments.json) is not built."
        )
    rates = data["doseRates"]
    every = [_entry(e) for e in data["experiments"]]
    chosen = [e for e in every if status in (None, e.status)]
    note = None
    if not chosen:
        have = sorted({e.status for e in every})
        note = (
            f"No experiment has status '{status}'. Statuses present: {', '.join(have)}."
        )
    return ExperimentListResult(
        experiments=chosen,
        note=note,
        dose_rates=[
            DoseRate(
                code=c, predicted_mgy_h=r["predicted"], measured_mgy_h=r["measured"]
            )
            for c, r in rates["codes"].items()
        ],
        experiment3_labels=rates["experiment3Labels"],
    )


class ExperimentView(BaseModel):
    kind: Literal["experiment"] = "experiment"
    slug: str
    page: str | None = None


class ExperimentResult(BaseModel):
    experiment: ExperimentEntry
    page: str | None = None
    post: str | None
    post_chars: int = 0
    next_start: int | None = None
    view: ExperimentView
    note: str | None = None


def _strip_directives(md: str) -> str:
    lines = [ln for ln in md.splitlines() if not _DIRECTIVE.match(ln)]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


async def get_experiment(
    slug: str, page: str | None = None, start: int = 0
) -> ExperimentResult | ToolError:
    """One experiment from the site: its metadata and the text of its write-up.

    `slug` comes from list_experiments, for example "rpe1-exp4-cdkn1a".
    `page` names an extra page of the post (listed in `pages`, for example
    "cell-states"); omit it for the overview. Long write-ups come in parts of
    about 6,000 characters: if `next_start` is set, call again with
    start=next_start to read on.

    Charts and figures are left out of the text; the user can open the post.
    Stub and draft posts are work in progress: say so when citing one. Repeat
    any `note`.

    If the slug or page is unknown, returns `error` and `suggestions`.
    """
    data = _experiments_data()
    if data is None:
        return ToolError(
            error="The experiment registry (experiments.json) is not built."
        )
    by_slug = {e["slug"]: e for e in data["experiments"]}
    e = by_slug.get(slug.strip().lower())
    if e is None:
        close = difflib.get_close_matches(
            slug.strip().lower(), list(by_slug), n=5, cutoff=0.4
        )
        return ToolError(
            error=f"No experiment with slug '{slug}'",
            suggestions=close or list(by_slug),
        )
    page_slugs = [p["slug"] for p in e.get("pages") or []]
    if page is not None and page.strip() in ("", "overview"):
        page = None
    if page is not None and page not in page_slugs:
        return ToolError(
            error=f"'{e['slug']}' has no page '{page}'",
            suggestions=page_slugs or ["(no extra pages; omit page)"],
        )
    path = _post_path(e["slug"], page)
    body = _strip_directives(path.read_text()) if path.exists() else None
    start = max(0, start)
    part = None
    next_start = None
    if body is not None:
        part = body[start : start + POST_CHARS]
        if start + POST_CHARS < len(body):
            cut = part.rfind("\n\n")
            if cut > POST_CHARS // 2:
                part = part[:cut]
            next_start = start + len(part)
        part = part.strip()
    status = (
        next(p["status"] for p in e["pages"] if p["slug"] == page)
        if page
        else e["status"]
    )
    notes = [EXPERIMENT_NOTES.get(e["slug"])]
    if body is None and not page and page_slugs:
        notes.append(
            "The overview has no write-up; read its pages instead: "
            + ", ".join(page_slugs)
            + "."
        )
    elif body is None:
        notes.append("This experiment has no write-up yet; only its metadata is known.")
    elif status != "published":
        notes.append(f"This write-up is a {status}, not a finished post.")
    return ExperimentResult(
        experiment=_entry(e),
        page=page,
        post=part,
        post_chars=len(body or ""),
        next_start=next_start,
        view=ExperimentView(slug=e["slug"], page=page),
        note=" ".join(n for n in notes if n) or None,
    )


# ---------------------------------------------------------------------------
# find_data_files
# ---------------------------------------------------------------------------

FILES_FOR_MODEL = 15
FILES_FOR_CARD = 50
# Above this, a browser download is a poor choice.
LARGE_FILE_BYTES = 5_000_000_000
# Listing order: what people usually want first.
FILE_TYPE_ORDER = [
    "counts",
    "tpm",
    "diffexp",
    "matrix",
    "variants",
    "plate",
    "bam",
    "raw",
    "other",
    "image",
]
EXP3_FILES_NOTE = (
    "Experiment 3 labels doses by predicted dose rate in mGy/h "
    "(0.001 = dA, 0.01 = dB, 0.1 = dC, 1 = dD, 2 = dE)."
)
SCRNA_FILES_NOTE = (
    "Single-cell samples are labelled 0 and A-E. These are the single-cell "
    "data's own doses, not the codes dA-dJ."
)

FileType = Annotated[
    Literal[
        "counts",
        "tpm",
        "diffexp",
        "matrix",
        "variants",
        "plate",
        "bam",
        "raw",
        "other",
        "image",
    ]
    | None,
    BeforeValidator(_blank_is_none),
]
FileAssay = Annotated[
    Literal["rnaseq", "dna", "single_cell", "cell_painting"] | None,
    BeforeValidator(_blank_is_none),
]
Genotype = Annotated[Literal["KO", "WT"] | None, BeforeValidator(_blank_is_none)]
OptionalText = Annotated[str | None, BeforeValidator(_blank_is_none)]


class FileEntry(BaseModel):
    name: str
    experiment_folder: str
    type: str
    size: str | None = None
    dose: str | None = None
    week: int | None = None
    measured: str | None = None


class FileViewItem(BaseModel):
    path: str
    size: int
    type: str
    title: str | None = None
    measured_at: str | None = None


class FilesView(BaseModel):
    """Paths, not URLs: the page builds each link from the indexed path."""

    kind: Literal["files"] = "files"
    items: list[FileViewItem]
    total: int
    folder: str
    indexed_at: str | None = None


class DataFilesResult(BaseModel):
    total: int
    doses: list[str] = []
    weeks: list[int] = []
    files: list[FileEntry]
    not_listed: int = 0
    available: dict[str, int] | None = None
    view: FilesView | None = None
    note: str | None = None


STALE_NOTE = (
    "The file list, made on {date}, is out of date: some files it names have been "
    "moved or removed and are left out here."
)

NONE_NOTE = (
    "The data server's complete file list, made on {date}, has no file matching "
    "this request."
)
GONE_NOTE = (
    "The files matching this request were on the data server on {date} but have "
    "since been moved or removed, so there is nothing to link to. Where they went "
    "is not known."
)


def _bytes(n: int) -> str:
    x = float(n)
    for unit in ("B", "KB", "MB", "GB"):
        if x < 1000:
            return f"{x:.0f} {unit}" if unit == "B" else f"{x:.1f} {unit}"
        x /= 1000
    return f"{x:.1f} TB"


def _tally(files: list[datafiles.DataFile]) -> dict[str, int]:
    """Files per "assay type", for example {"rnaseq counts": 1}."""
    out: dict[str, int] = {}
    for f in sorted(files, key=lambda f: FILE_TYPE_ORDER.index(f.type)):
        key = f"{f.assay} {f.type}" if f.assay else f.type
        out[key] = out.get(key, 0) + 1
    return out


def _natural(text: str) -> list[tuple[int, int, str]]:
    return [
        (0, int(t), "") if t.isdigit() else (1, 0, t.lower())
        for t in re.split(r"(\d+)", text)
        if t
    ]


def _file_notes(files: list[datafiles.DataFile]) -> list[str]:
    out: list[str] = []
    if any(f.folder.startswith("RPE1_Recovery") and f.type == "diffexp" for f in files):
        out.append(
            "In the Recovery differential-expression table: "
            + STUDY_NOTES["rpe1_recovery1"]
        )
    if any(
        f.folder == "RPE1_Experiment3" and f.type in ("diffexp", "variants")
        for f in files
    ):
        out.append(EXP3_FILES_NOTE)
    if any(f.folder.startswith("RPE1_Recovery") and f.week is not None for f in files):
        out.append("For Recovery files, week means the sampling session, S1-S8.")
    if any(f.assay == "single_cell" and f.dose for f in files):
        out.append(SCRNA_FILES_NOTE)
    if any(f.size > LARGE_FILE_BYTES for f in files):
        out.append("Some files are over 5 GB; a Globus transfer suits those better.")
    return out


async def find_data_files(
    experiment: OptionalText = None,
    assay: FileAssay = None,
    file_type: FileType = None,
    dose: OptionalText = None,
    week: OptionalExperiment = None,
    genotype: Genotype = None,
    query: OptionalText = None,
) -> DataFilesResult | ToolError:
    """Find LUCID data files and show the user links to open or download them.

    Use when the user asks for a file, a download, raw data, or where data is.
    Not for values inside the data: use the expression, pathway, single-cell
    and mutation tools for those. Give at least one argument, and omit any the
    user did not ask about.

    - `experiment`: a slug from list_experiments (rpe1-exp1, rpe1-exp2,
      rpe1-exp3, rpe1-exp4-cdkn1a, rpe1-recovery, huvec-exp1, fibroblast-exp1,
      fibroblast-exp2) or an expression dataset id. Omit to search them all.
    - `assay`: "rnaseq" (bulk), "dna", "single_cell" or "cell_painting". Only
      when the user names one: BAM and raw files exist for several assays, so
      a guess hides the rest.
    - `file_type`: "counts", "tpm" or "diffexp" (one table per experiment, all
      samples); "matrix" (single-cell matrices, h5ad); "variants" (VCF, MAF,
      RUFUS output); "bam" (alignments and their indexes); "raw" (sequencing
      or imaging archives, FASTQ); "plate" (Cell Painting plates, opened in the
      site's image viewer); "image"; "other".
    - `dose`: a code such as "dE" or "d0"; for single-cell files "0" or "A"-"E".
    - `week`: the week number, or the session number (S1-S8) for rpe1-recovery.
    - `genotype`: "KO" or "WT", for the CDKN1A knockout experiment only.
    - `query`: words that must all appear in the file's path, such as "R1" or
      "multiqc". Do not repeat the other arguments here.

    Returns the number of matches, the doses and weeks found in their names, the
    first 15 (name, type, size, dose, week) and any `note` to pass on. Do not
    state doses or weeks for the files beyond those returned. The page shows the
    links itself, so do not list every file or write out a link.

    A `total` of 0 is a final answer: no such file is on the data server. Tell
    the user, mention what `available` lists instead (assay, type and number of
    files) or what its `note` says, and do not search again, whether with
    other arguments or other tools.
    """
    if all(
        x is None for x in (experiment, assay, file_type, dose, week, genotype, query)
    ):
        return ToolError(
            error="Give at least one of experiment, assay, file_type or query.",
            suggestions=list(datafiles.SLUG_FOLDERS),
        )
    try:
        index = await datafiles.get_index()
    except datafiles.IndexUnavailableError:
        return ToolError(error="The data file index is unavailable right now.")

    scope = index.files
    if experiment is not None:
        folders = datafiles.resolve_experiment(experiment, index)
        if folders is None:
            names = [*datafiles.SLUG_FOLDERS, *index.folders]
            close = difflib.get_close_matches(experiment, names, n=5, cutoff=0.5)
            return ToolError(
                error=f"No data folder for experiment '{experiment}'",
                suggestions=close or names,
            )
        scope = [f for f in scope if f.folder in folders]

    terms = (query or "").lower().split()
    want = datafiles.normalise_dose(dose) if dose else None

    def fits(f: datafiles.DataFile) -> bool:
        # An archive whose name does not say which assay it holds stays in.
        unlabelled = f.assay is None and f.type == "raw"
        return (
            (assay is None or f.assay == assay or unlabelled)
            and (file_type is None or f.type == file_type)
            and all(t in f.path.lower() for t in terms)
        )

    def sample(f: datafiles.DataFile) -> list[bool | None]:
        """For each sample filter: does the name match, or not say (None)?"""
        checks: list[bool | None] = []
        if want is not None:
            # "dA" means the single-cell "A" only when single cell was asked for.
            single = f.assay == "single_cell"
            asked = assay == "single_cell" or not (dose or "").lower().startswith("d")
            target = want[1:] if single and asked else want
            checks.append(None if f.dose is None else f.dose == target)
        if week is not None:
            checks.append(None if f.week is None else f.week == week)
        if genotype is not None:
            checks.append(None if f.genotype is None else f.genotype == genotype)
        return checks

    pool = [f for f in scope if fits(f)]
    found = [f for f in pool if all(sample(f))]
    notes: list[str] = []
    if not found:
        # Whole-experiment tables and archives carry no dose or week: offer those,
        # but never a file labelled with a different sample.
        found = [
            f
            for f in pool
            if f.type != "image" and all(c is not False for c in sample(f))
        ]
        if found:
            notes.append(
                "No file name matches that exact dose, week or genotype. These files "
                "do not name one of them and may cover several samples."
            )
    found.sort(
        key=lambda f: (
            FILE_TYPE_ORDER.index(f.type),
            f.folder,
            _natural(f.name),
            f.path,
        )
    )
    # Check the links that will be shown, so the card has no dead ones.
    shown = found[:FILES_FOR_CARD]
    alive = await datafiles.drop_missing(shown)
    stale = len(alive) < len(shown)
    found = alive + found[FILES_FOR_CARD:] if alive else []
    if not found:
        return DataFilesResult(
            total=0,
            files=[],
            # Counts from a list just shown to be wrong would mislead.
            available=None if stale else _tally(scope),
            note=(GONE_NOTE if stale else NONE_NOTE).format(date=index.crawled_at),
        )
    if stale:
        notes.append(STALE_NOTE.format(date=index.crawled_at))
    notes += _file_notes(found)
    only_experiment = all(
        x is None for x in (assay, file_type, dose, week, genotype, query)
    )
    return DataFilesResult(
        total=len(found),
        doses=sorted({f.dose for f in found if f.dose}),
        weeks=sorted({f.week for f in found if f.week is not None}),
        files=[
            FileEntry(
                name=f.name,
                experiment_folder=f.folder,
                type=f.type,
                size=None if f.type == "plate" else _bytes(f.size),
                dose=f.dose,
                week=f.week,
                measured=f.measured_at,
            )
            for f in found[:FILES_FOR_MODEL]
        ],
        not_listed=max(0, len(found) - FILES_FOR_MODEL),
        available=_tally(scope) if only_experiment else None,
        view=FilesView(
            items=[
                FileViewItem(
                    path=f.path,
                    size=f.size,
                    type=f.type,
                    title=f.title,
                    measured_at=f.measured_at,
                )
                for f in found[:FILES_FOR_CARD]
            ],
            total=len(found),
            folder=datafiles.common_folder(found),
            indexed_at=index.crawled_at,
        ),
        note=" ".join(notes) or None,
    )


# The tools registered with the chat agent, in the order the model sees them.
TOOLS: list[Callable[..., Awaitable[BaseModel]]] = [
    search_literature,
    get_gene_expression,
    get_pathway_scores,
    get_scrna_gene,
    get_scrna_pathway,
    get_mutations,
    list_hypotheses,
    get_hypothesis,
    list_experiments,
    get_experiment,
    find_data_files,
]
