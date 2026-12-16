"""Chat agent tools, against the real data files.

Expression tests read data/lucid_expression.db and skip with a reason when it is
missing. Hypothesis tests read frontend/public/hypotheses.json.
"""

from __future__ import annotations

import asyncio
import json
from typing import TYPE_CHECKING, Any, TypeVar

import httpx
import pytest
from pydantic_ai import Agent
from pydantic_ai.messages import (
    ModelMessage,
    ModelRequest,
    ModelResponse,
    TextPart,
    ToolCallPart,
    ToolReturnPart,
)
from pydantic_ai.models.function import AgentInfo, FunctionModel

from lucid_rag.app import chat_tools, expression, mutations, pathway, scrna
from lucid_rag.app.chat_tools import (
    GeneExpressionResult,
    HypothesisResult,
    ToolError,
    get_gene_expression,
    get_hypothesis,
)
from lucid_rag.app.config import get_settings

if TYPE_CHECKING:
    from collections.abc import Coroutine

T = TypeVar("T")

needs_expression_db = pytest.mark.skipif(
    not expression._db_path().exists(),
    reason=f"expression database not found: {expression._db_path()}",
)
needs_pathway_db = pytest.mark.skipif(
    not (expression._db_path().exists() and pathway._db_path().exists()),
    reason="expression or pathway database not found",
)
needs_scrna_db = pytest.mark.skipif(
    not scrna._db_path().exists(),
    reason=f"single-cell database not found: {scrna._db_path()}",
)
needs_hypotheses = pytest.mark.skipif(
    not chat_tools.HYPOTHESES_JSON.exists(),
    reason=f"hypotheses.json not found: {chat_tools.HYPOTHESES_JSON}",
)


def run(coro: Coroutine[Any, Any, T]) -> T:
    """Run one tool call, closing the shared expression connection in the same loop."""

    async def go() -> T:
        try:
            return await coro
        finally:
            await expression.close_db()
            await pathway.close_db()
            await scrna.close_db()

    return asyncio.run(go())


# ---------------------------------------------------------------------------
# get_gene_expression
# ---------------------------------------------------------------------------


@needs_expression_db
def test_gene_expression_compact_and_under_cap() -> None:
    # CDKN1A responds in many studies, so it has many significant rows.
    r = run(get_gene_expression("cdkn1a"))
    assert isinstance(r, GeneExpressionResult)
    assert r.gene == "CDKN1A"
    assert r.studies
    assert r.view.kind == "gene"
    assert r.view.datasets == [s.dataset_id for s in r.studies]
    assert len(r.model_dump_json(exclude_none=True)) <= chat_tools.MAX_RESULT_CHARS
    for s in r.studies:
        assert len(s.significant_rows) <= chat_tools.MAX_ROWS
        assert s.n_significant == len(s.significant_rows) + s.truncated
        assert all(p.padj is not None and p.padj < 0.05 for p in s.significant_rows)
    assert any(s.n_significant for s in r.studies)


@needs_expression_db
def test_gene_expression_comparison_and_recovery_note() -> None:
    r = run(get_gene_expression("CDKN1A"))
    assert isinstance(r, GeneExpressionResult)
    by_id = {s.dataset_id: s for s in r.studies}
    assert all(s.comparison for s in r.studies)
    assert "KO vs WT" in (by_id["rpe1_ko_vs_wt"].comparison or "")
    assert by_id["rpe1_recovery1"].note == chat_tools.STUDY_NOTES["rpe1_recovery1"]
    assert by_id["rpe1_exp1"].note is None


@needs_expression_db
def test_gene_expression_size_cap_trims_rows(monkeypatch: pytest.MonkeyPatch) -> None:
    # A tight cap forces the row cap down; the per-study summary survives.
    monkeypatch.setattr(chat_tools, "MAX_RESULT_CHARS", 3000)
    r = run(get_gene_expression("CDKN1A"))
    assert isinstance(r, GeneExpressionResult)
    assert all(len(s.significant_rows) < chat_tools.MAX_ROWS for s in r.studies)
    assert any(s.truncated for s in r.studies)


@needs_expression_db
def test_gene_expression_unknown_gene_suggests() -> None:
    r = run(get_gene_expression("CDKN1Z"))
    assert isinstance(r, ToolError)
    assert "not found" in r.error
    assert r.suggestions
    assert all(g.upper().startswith("CDKN1") for g in r.suggestions)


@needs_expression_db
def test_gene_expression_nonsense_does_not_raise() -> None:
    r = run(get_gene_expression("qqqqqqqq"))
    assert isinstance(r, ToolError)


def test_gene_expression_missing_database(monkeypatch: pytest.MonkeyPatch) -> None:
    async def missing(gene: str) -> Any:
        raise RuntimeError("Expression database not found: /nowhere")

    monkeypatch.setattr(expression, "get_gene_all_studies", missing)
    r = asyncio.run(get_gene_expression("CDKN1A"))
    assert isinstance(r, ToolError)
    assert "not available" in r.error


# ---------------------------------------------------------------------------
# get_hypothesis
# ---------------------------------------------------------------------------


@needs_hypotheses
@pytest.mark.parametrize(
    ("query", "want"),
    [
        ("h1b-p", "h1b-p"),
        ("H1b", "h1b-p"),
        ("h1b", "h1b-p"),  # a bare code is the proposal hypothesis
        ("h1c", "h1c-p"),  # what the model sent live on 2026-11-29
        ("P5", "p5"),
        ("p5", "p5"),
        ("Aim 1", "aim1"),
        ("A2", "aim2"),
        ("aim3", "aim3"),
    ],
)
def test_hypothesis_resolves_ids_and_codes(query: str, want: str) -> None:
    r = asyncio.run(get_hypothesis(query))
    assert isinstance(r, HypothesisResult)
    assert r.id == want
    assert r.view.id == want


@needs_hypotheses
def test_hypothesis_code_clash_names_the_mechanistic_one() -> None:
    r = asyncio.run(get_hypothesis("h1c"))
    assert isinstance(r, HypothesisResult)
    assert r.id == "h1c-p"
    assert r.also_matches is not None
    assert r.also_matches.id == "h1c"
    assert r.also_matches.type == "Mechanistic hypothesis"
    exact = asyncio.run(get_hypothesis("h1c-p"))
    assert isinstance(exact, HypothesisResult)
    assert exact.also_matches is None

    m = asyncio.run(get_hypothesis("h1c", mechanistic=True))
    assert isinstance(m, HypothesisResult)
    assert (m.id, m.type, m.also_matches) == ("h1c", "Mechanistic hypothesis", None)
    assert isinstance(asyncio.run(get_hypothesis("h1c-p", mechanistic=True)), ToolError)


@needs_hypotheses
def test_hypothesis_proposal_fields() -> None:
    r = asyncio.run(get_hypothesis("H1c"))
    assert isinstance(r, HypothesisResult)
    assert r.type == "Proposal hypothesis"
    assert r.label.startswith("H1c")
    assert r.decisive_test
    assert r.pruned_if
    groups = {g.group: g for g in r.neighbours}
    assert [n.id for n in groups["Aim"].nodes] == ["aim1"]
    assert "h1c-p" not in {n.id for n in groups["Rivals"].nodes}
    assert groups["Rivals"].count == len(groups["Rivals"].nodes)


@needs_hypotheses
def test_hypothesis_granular_groups_are_capped() -> None:
    g = chat_tools._Graph(chat_tools._load_json(chat_tools.HYPOTHESES_JSON))
    # The proposal hypothesis with the most granular hypotheses under it.
    phyp = max(
        (n for n in g.nodes if n["type"] == "phyp"),
        key=lambda n: len(g.linked(n["id"], "classifies", True)),
    )
    total = len(g.linked(phyp["id"], "classifies", True))
    assert total > chat_tools.GRANULAR_SHOWN, (
        "need a node with many granular hypotheses"
    )
    r = asyncio.run(get_hypothesis(phyp["id"]))
    assert isinstance(r, HypothesisResult)
    gran = next(x for x in r.neighbours if x.group == "Granular hypotheses")
    assert gran.count == total
    assert len(gran.nodes) == chat_tools.GRANULAR_SHOWN
    rank = [chat_tools.CONFIDENCE_RANK.get(n.confidence or "", 3) for n in gran.nodes]
    assert rank == sorted(rank)


@needs_hypotheses
def test_hypothesis_every_node_fits() -> None:
    g = chat_tools._Graph(chat_tools._load_json(chat_tools.HYPOTHESES_JSON))
    for n in g.nodes:
        r = asyncio.run(get_hypothesis(n["id"]))
        assert isinstance(r, HypothesisResult), n["id"]
        assert (
            len(r.model_dump_json(exclude_none=True)) <= chat_tools.MAX_RESULT_CHARS
        ), n["id"]


@needs_hypotheses
def test_hypothesis_unknown_id_suggests() -> None:
    r = asyncio.run(get_hypothesis("H1z"))
    assert isinstance(r, ToolError)
    assert "H1z" in r.error
    assert r.suggestions
    assert all(isinstance(s, str) for s in r.suggestions)


@needs_hypotheses
def test_hypothesis_no_curated_evidence_says_so() -> None:
    r = asyncio.run(get_hypothesis("h1a-p"))
    assert isinstance(r, HypothesisResult)
    if not r.curated_experiments and not r.curated_charts:
        assert r.note and "curated" in r.note


@needs_hypotheses
def test_hypothesis_reads_curated_evidence(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Any
) -> None:
    exps = tmp_path / "experiments.json"
    exps.write_text(
        '{"experiments": ['
        '{"slug": "a", "title": "A", "status": "draft", "hypotheses": ["h1c-p"]},'
        '{"slug": "b", "title": "B", "hypotheses": ["h2a-p"]}]}'
    )
    pins = tmp_path / "pins.json"
    pins.write_text(
        '[{"hypothesis": "h1c-p", "kind": "gene", "gene": "CDKN1A", "note": "n"}]'
    )
    monkeypatch.setattr(chat_tools, "EXPERIMENTS_JSON", exps)
    monkeypatch.setattr(chat_tools, "PINS_JSON", pins)
    r = asyncio.run(get_hypothesis("H1c"))
    assert isinstance(r, HypothesisResult)
    assert [e.slug for e in r.curated_experiments] == ["a"]
    assert r.curated_experiments[0].status == "draft"
    assert [(c.kind, c.gene) for c in r.curated_charts] == [("gene", "CDKN1A")]
    assert r.note is None


# ---------------------------------------------------------------------------
# search_literature (RAGStack faked with httpx.MockTransport)
# ---------------------------------------------------------------------------


def _source(i: int, text: str = "Passage text.") -> dict[str, Any]:
    return {
        "doc_id": f"doc{i}",
        "chunk_id": f"doc{i}:0",
        "content": text,
        "score": 0.9 - i / 100,
        "metadata": {
            "title": f"Paper {i}",
            "year": "2020",
            "doi": f"10.1/{i}",
            "citation": f"Author {i} (2020) Paper {i}.",
        },
    }


def _fake_ragstack(
    monkeypatch: pytest.MonkeyPatch,
    handler: Any,
) -> list[httpx.Request]:
    seen: list[httpx.Request] = []

    def record(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return handler(request)  # type: ignore[no-any-return]

    monkeypatch.setattr(
        chat_tools,
        "_ragstack_client",
        lambda: httpx.AsyncClient(transport=httpx.MockTransport(record)),
    )
    s = get_settings()
    monkeypatch.setattr(s, "ragstack_base_url", "http://ragstack.test/api")
    monkeypatch.setattr(s, "ragstack_api_key", "test-key")
    return seen


def _run_search(*arg_sets: dict[str, Any]) -> list[Any]:
    """Run search_literature through an agent, one model step per call, and
    return each tool result as the model saw it."""
    calls = list(arg_sets)

    def model(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        step = sum(isinstance(m, ModelResponse) for m in messages)
        if step < len(calls):
            return ModelResponse(
                parts=[
                    ToolCallPart(
                        "search_literature", calls[step], tool_call_id=f"c{step}"
                    )
                ]
            )
        return ModelResponse(parts=[TextPart("done")])

    agent = Agent(FunctionModel(model), tools=[chat_tools.search_literature])
    result = agent.run_sync("q")
    return [
        p.content
        for m in result.all_messages()
        if isinstance(m, ModelRequest)
        for p in m.parts
        if isinstance(p, ToolReturnPart)
    ]


def test_search_literature_numbers_and_trims(monkeypatch: pytest.MonkeyPatch) -> None:
    long = "word " * 400
    seen = _fake_ragstack(
        monkeypatch,
        lambda r: httpx.Response(200, json={"sources": [_source(1, long), _source(2)]}),
    )
    [r] = _run_search({"query": "CDKN1A after low dose", "top_k": 40})
    assert isinstance(r, chat_tools.LiteratureResult)
    assert [p.n for p in r.passages] == [1, 2]
    assert r.passages[0].citation == "Author 1 (2020) Paper 1."
    assert len(r.passages[0].text) <= chat_tools.PASSAGE_CHARS + 2
    assert r.passages[0].text.endswith("…")
    # The view keeps the whole passage for the browser.
    assert r.view.kind == "sources"
    assert r.view.sources[0]["content"] == long
    assert r.view.sources[0]["n"] == 1

    [req] = seen
    assert str(req.url) == "http://ragstack.test/api/v1/retrieve"
    assert req.headers["X-API-Key"] == "test-key"
    assert json.loads(req.content) == {"query": "CDKN1A after low dose", "top_k": 15}


def test_search_literature_numbers_carry_on(monkeypatch: pytest.MonkeyPatch) -> None:
    _fake_ragstack(
        monkeypatch,
        lambda r: httpx.Response(
            200, json={"sources": [_source(1), _source(2), _source(3)]}
        ),
    )
    first, second = _run_search({"query": "a"}, {"query": "b"})
    assert [p.n for p in first.passages] == [1, 2, 3]
    assert [p.n for p in second.passages] == [4, 5, 6]
    assert [s["n"] for s in second.view.sources] == [4, 5, 6]


def test_search_literature_upstream_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    _fake_ragstack(monkeypatch, lambda r: httpx.Response(500, text="boom"))
    [r] = _run_search({"query": "a"})
    assert isinstance(r, ToolError)
    assert "unavailable" in r.error


def test_search_literature_not_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    _fake_ragstack(monkeypatch, lambda r: httpx.Response(200, json={"sources": []}))
    monkeypatch.setattr(get_settings(), "ragstack_base_url", "")
    [r] = _run_search({"query": "a"})
    assert isinstance(r, ToolError)
    assert "not configured" in r.error


def test_search_literature_no_hits(monkeypatch: pytest.MonkeyPatch) -> None:
    _fake_ragstack(monkeypatch, lambda r: httpx.Response(200, json={"sources": []}))
    [r] = _run_search({"query": "a"})
    assert isinstance(r, chat_tools.LiteratureResult)
    assert r.passages == []
    assert r.note


# ---------------------------------------------------------------------------
# get_pathway_scores
# ---------------------------------------------------------------------------


@needs_pathway_db
@pytest.mark.parametrize(
    ("term", "library", "want"),
    [
        ("p53 Pathway", "hallmark", "p53 Pathway"),
        ("P53 PATHWAY", "hallmark", "p53 Pathway"),
        ("DNA Repair", "go_bp", "DNA Repair (GO:0006281)"),  # GO id left off
        ("Cell Cycle Checkpoints", "reactome", "Cell Cycle Checkpoints R-HSA-69620"),
    ],
)
def test_pathway_scores_resolves_terms(term: str, library: str, want: str) -> None:
    r = run(chat_tools.get_pathway_scores(term, library))  # type: ignore[arg-type]
    assert isinstance(r, chat_tools.PathwayScoresResult), r
    assert r.term == want
    assert r.view.kind == "pathway"
    assert r.view.term == want
    assert r.view.library == chat_tools.LIBRARY_NAMES[library]
    assert r.view.datasets == [s.dataset_id for s in r.studies]
    assert len(r.model_dump_json(exclude_none=True)) <= chat_tools.MAX_RESULT_CHARS
    for s in r.studies:
        assert s.n_significant == len(s.significant_rows) + s.truncated
        assert all(p.fdr is not None and p.fdr < 0.05 for p in s.significant_rows)


@needs_pathway_db
def test_pathway_scores_unknown_term_suggests() -> None:
    r = run(chat_tools.get_pathway_scores("p53 pathwya", "hallmark"))
    assert isinstance(r, ToolError)
    assert r.suggestions == ["p53 Pathway"]
    r = run(chat_tools.get_pathway_scores("TNF alpha signalling", "hallmark"))
    assert isinstance(r, ToolError)
    assert "TNF-alpha Signaling via NF-kB" in r.suggestions


@needs_pathway_db
def test_pathway_scores_ambiguous_name_suggests() -> None:
    # Several Reactome terms contain this name; none is it with the id removed.
    r = run(chat_tools.get_pathway_scores("TP53 Activity", "reactome"))
    assert isinstance(r, ToolError)
    assert len(r.suggestions) > 1
    assert all("TP53 Activity" in t for t in r.suggestions)


def test_pathway_scores_passes_library_explicitly(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Handlers called directly keep FastAPI `Query` objects as defaults, so the
    # tool must pass `library` itself.
    seen: list[Any] = []

    async def fake(term: str, library: Any = None) -> Any:
        seen.append(library)
        return pathway.AllStudiesPathwayResponse(library=library, term=term, results=[])

    async def no_comparisons() -> dict[str, str | None]:
        return {}

    monkeypatch.setattr(pathway, "get_pathway_all_studies", fake)
    monkeypatch.setattr(chat_tools, "_comparisons", no_comparisons)
    r = asyncio.run(chat_tools.get_pathway_scores("Cell Cycle", "reactome"))
    assert isinstance(r, chat_tools.PathwayScoresResult)
    assert seen == ["Reactome_2022"]
    assert r.note


def test_pathway_scores_missing_database(monkeypatch: pytest.MonkeyPatch) -> None:
    async def missing(term: str, library: Any = None) -> Any:
        raise RuntimeError("Pathway database not found: /nowhere")

    monkeypatch.setattr(pathway, "get_pathway_all_studies", missing)
    r = asyncio.run(chat_tools.get_pathway_scores("p53 Pathway"))
    assert isinstance(r, ToolError)
    assert "not available" in r.error


# ---------------------------------------------------------------------------
# get_scrna_gene, get_scrna_pathway
# ---------------------------------------------------------------------------


@needs_scrna_db
def test_scrna_gene_rows_and_caveat() -> None:
    r = run(chat_tools.get_scrna_gene("cdkn1a"))
    assert isinstance(r, chat_tools.ScrnaGeneResult)
    assert r.gene == "CDKN1A"
    assert r.view.kind == "scrna_gene"
    assert r.view.gene == "CDKN1A"
    assert r.note == chat_tools.SCRNA_CAVEAT
    assert "knockout versus wild type" in r.design
    assert "do not" in r.design and "dose response" in r.design
    assert len(r.rows) + len(r.not_reported) == 12  # 4 doses x 3 phases
    assert {p.dose for p in r.rows} <= set(chat_tools.SCRNA_DOSE_GY.values())
    # Significant rows come first.
    sig = [p.padj is not None and p.padj < 0.05 for p in r.rows]
    assert sig == sorted(sig, reverse=True)
    assert r.n_significant == sum(sig)


@needs_scrna_db
def test_scrna_gene_unknown_suggests() -> None:
    r = run(chat_tools.get_scrna_gene("CDKN1Z"))
    assert isinstance(r, ToolError)
    assert "CDKN1A" in r.suggestions


@needs_scrna_db
@pytest.mark.parametrize(
    ("name", "collection", "want"),
    [
        ("P53 PATHWAY", "hallmark", "HALLMARK_P53_PATHWAY"),
        ("p53 Pathway", "hallmark", "HALLMARK_P53_PATHWAY"),
        ("HALLMARK_E2F_TARGETS", "hallmark", "HALLMARK_E2F_TARGETS"),
        ("DNA repair", "go_bp", "GOBP_DNA_REPAIR"),
        ("cell cycle checkpoints", "reactome", "REACTOME_CELL_CYCLE_CHECKPOINTS"),
    ],
)
def test_scrna_pathway_resolves(name: str, collection: str, want: str) -> None:
    r = run(chat_tools.get_scrna_pathway(name, collection))  # type: ignore[arg-type]
    assert isinstance(r, chat_tools.ScrnaPathwayResult), r
    assert r.pathway == want
    assert r.view.model_dump() == {
        "kind": "scrna_pathway",
        "pathway": want,
        "collection": collection,
    }
    assert r.note == chat_tools.SCRNA_CAVEAT
    assert r.design == chat_tools.SCRNA_DESIGN
    assert r.rows


@needs_scrna_db
def test_scrna_pathway_unknown_suggests() -> None:
    r = run(chat_tools.get_scrna_pathway("TNF-alpha Signaling via NF-kB"))
    assert isinstance(r, ToolError)
    assert r.suggestions[0] == "HALLMARK_TNFA_SIGNALING_VIA_NFKB"
    r = run(chat_tools.get_scrna_pathway("apoptosiss"))
    assert isinstance(r, ToolError)
    assert r.suggestions == ["HALLMARK_APOPTOSIS"]


def test_scrna_pathway_passes_query_args_explicitly(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen: dict[str, Any] = {}

    async def fake_search(**kwargs: Any) -> Any:
        seen["search"] = kwargs
        return scrna.PathwaysResponse(
            collection="reactome",
            source="contrast",
            terms=[scrna.PathwayTerm(pathway="REACTOME_X", label="X")],
            total=1,
        )

    async def fake_get(pathway_id: str, **kwargs: Any) -> Any:
        seen["get"] = kwargs
        return scrna.PathwayResponse(
            collection="reactome",
            source="contrast",
            pathway=pathway_id,
            label="X",
            rows=[],
        )

    monkeypatch.setattr(scrna, "search_pathways", fake_search)
    monkeypatch.setattr(scrna, "get_pathway", fake_get)
    r = asyncio.run(chat_tools.get_scrna_pathway("X", "reactome"))
    assert isinstance(r, chat_tools.ScrnaPathwayResult)
    assert seen["search"] == {
        "collection": "reactome",
        "source": "contrast",
        "q": "X",
        "limit": scrna.BROWSE_LIMIT,
    }
    assert seen["get"] == {"collection": "reactome", "source": "contrast"}


def test_scrna_missing_database(monkeypatch: pytest.MonkeyPatch) -> None:
    async def missing(*args: Any, **kwargs: Any) -> Any:
        raise RuntimeError("Single-cell database not found: /nowhere")

    monkeypatch.setattr(scrna, "get_gene", missing)
    monkeypatch.setattr(scrna, "search_pathways", missing)
    for coro in (chat_tools.get_scrna_gene("A"), chat_tools.get_scrna_pathway("A")):
        r = asyncio.run(coro)
        assert isinstance(r, ToolError)
        assert "not available" in r.error


# ---------------------------------------------------------------------------
# get_mutations
# ---------------------------------------------------------------------------

needs_mutations = pytest.mark.skipif(
    not get_settings().mutation_counts_path_abs.is_file(),
    reason="mutation counts TSV not found",
)


@needs_mutations
def test_mutations_groups_and_exclusions() -> None:
    r = asyncio.run(chat_tools.get_mutations())
    assert isinstance(r, chat_tools.MutationsResult)
    assert r.experiments == [1, 2, 3, 4]
    assert r.view.model_dump() == {"kind": "mutations", "experiment": None}
    assert len(r.model_dump_json(exclude_none=True)) <= chat_tools.MAX_RESULT_CHARS
    # Contaminated libraries are out of the groups and listed with a reason.
    excluded = {e.sample for e in r.excluded}
    assert set(mutations.MISLABELED_KO) <= excluded
    assert "1_wk5" in excluded
    grouped = sum(g.n_libraries for g in r.groups)
    total = len(mutations.load_response().libraries)
    assert grouped == total - len(mutations.MISLABELED_KO)
    # Only experiment 4 is split by genotype.
    assert {g.genotype for g in r.groups if g.experiment != 4} == {None}
    assert {g.genotype for g in r.groups if g.experiment == 4} == {"KO", "WT"}
    for g in r.groups:
        assert g.n_libraries == len(g.libraries)
        assert g.mean_snp == round(sum(x[0] for x in g.libraries) / g.n_libraries, 1)


@needs_mutations
def test_mutations_one_experiment() -> None:
    r = asyncio.run(chat_tools.get_mutations(3))
    assert isinstance(r, chat_tools.MutationsResult)
    assert r.experiments == [3]
    assert [e.sample for e in r.excluded] == ["1_wk5"]
    assert r.view.experiment == 3


def test_mutations_bad_experiment_and_missing_file(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Any
) -> None:
    r = asyncio.run(chat_tools.get_mutations(5))
    assert isinstance(r, ToolError)
    monkeypatch.setattr(
        get_settings(), "mutation_counts_path", str(tmp_path / "missing.tsv")
    )
    r = asyncio.run(chat_tools.get_mutations())
    assert isinstance(r, ToolError)
    assert "not found" in r.error


@needs_mutations
@pytest.mark.parametrize("blank", ["", "all", None])
def test_mutations_blank_experiment_means_all(blank: Any) -> None:
    # Qwen sent experiment="" for "all experiments" on 2026-11-29.
    def model(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        if any(isinstance(m, ModelResponse) for m in messages):
            return ModelResponse(parts=[TextPart("done")])
        return ModelResponse(
            parts=[
                ToolCallPart("get_mutations", {"experiment": blank}, tool_call_id="c")
            ]
        )

    agent = Agent(FunctionModel(model), tools=[chat_tools.get_mutations])
    result = agent.run_sync("q")
    [out] = [
        p.content
        for m in result.all_messages()
        if isinstance(m, ModelRequest)
        for p in m.parts
        if isinstance(p, ToolReturnPart)
    ]
    assert isinstance(out, chat_tools.MutationsResult)
    assert out.experiments == [1, 2, 3, 4]


# ---------------------------------------------------------------------------
# list_hypotheses
# ---------------------------------------------------------------------------


@needs_hypotheses
@pytest.mark.parametrize("kind", ["all", "aim", "phyp", "orq", "mechanistic"])
def test_list_hypotheses_fits(kind: str) -> None:
    r = asyncio.run(chat_tools.list_hypotheses(kind))  # type: ignore[arg-type]
    assert isinstance(r, chat_tools.HypothesisListResult)
    assert r.view is None
    assert len(r.model_dump_json(exclude_none=True)) <= chat_tools.MAX_RESULT_CHARS
    assert r.granular_count > 0


@needs_hypotheses
def test_list_hypotheses_proposals_have_aim_and_rivals() -> None:
    r = asyncio.run(chat_tools.list_hypotheses("phyp"))
    assert isinstance(r, chat_tools.HypothesisListResult)
    assert len(r.proposal_hypotheses) == 13
    assert not r.aims and not r.open_problems and not r.mechanistic_hypotheses
    by_id = {e.id: e for e in r.proposal_hypotheses}
    h1b = by_id["h1b-p"]
    assert h1b.aim == "aim1"
    assert h1b.rivals and "h1b-p" not in h1b.rivals
    assert set(h1b.rivals) == {
        e.id for e in r.proposal_hypotheses if e.aim == "aim1" and e.id != "h1b-p"
    }


@needs_hypotheses
def test_list_hypotheses_all_is_compact() -> None:
    r = asyncio.run(chat_tools.list_hypotheses())
    assert isinstance(r, chat_tools.HypothesisListResult)
    assert (len(r.aims), len(r.proposal_hypotheses), len(r.open_problems)) == (
        3,
        13,
        10,
    )
    assert all(e.rivals is None for e in r.proposal_hypotheses)
    assert all(e.blurb is None for e in r.mechanistic_hypotheses)
    assert r.mechanistic_hypotheses


# ---------------------------------------------------------------------------
# list_experiments, get_experiment
# ---------------------------------------------------------------------------

needs_experiments = pytest.mark.skipif(
    not chat_tools.EXPERIMENTS_JSON.exists(),
    reason="experiments.json not built (node scripts/build_experiments.mjs)",
)


@needs_experiments
def test_list_experiments() -> None:
    r = asyncio.run(chat_tools.list_experiments())
    assert isinstance(r, chat_tools.ExperimentListResult)
    assert len(r.model_dump_json(exclude_none=True)) <= chat_tools.MAX_RESULT_CHARS
    by_slug = {e.slug: e for e in r.experiments}
    assert "rpe1-exp4-cdkn1a" in by_slug
    assert by_slug["rpe1-recovery"].note == chat_tools.RECOVERY_NOTE
    assert by_slug["rpe1-exp1"].note == chat_tools.RPE1_EXP1_NOTE
    assert by_slug["rpe1-exp1"].status == "draft"
    assert by_slug["rpe1-exp1"].has_post
    assert by_slug["rpe1-recovery"].has_post
    rates = {d.code: d for d in r.dose_rates}
    assert (rates["dD"].predicted_mgy_h, rates["dD"].measured_mgy_h) == ("1", "1.47")
    assert r.experiment3_labels["1"] == "dD"


@needs_experiments
def test_get_experiment_pages_through_a_long_post() -> None:
    first = asyncio.run(chat_tools.get_experiment("rpe1-exp4-cdkn1a", "cell-states"))
    assert isinstance(first, chat_tools.ExperimentResult)
    assert first.view.model_dump() == {
        "kind": "experiment",
        "slug": "rpe1-exp4-cdkn1a",
        "page": "cell-states",
    }
    assert first.note and "draft" in first.note
    parts = [first]
    while parts[-1].next_start is not None:
        nxt = asyncio.run(
            chat_tools.get_experiment(
                "rpe1-exp4-cdkn1a", "cell-states", parts[-1].next_start
            )
        )
        assert isinstance(nxt, chat_tools.ExperimentResult)
        parts.append(nxt)
        assert len(parts) < 20
    assert len(parts) > 1
    for p in parts:
        assert p.post is not None
        assert len(p.post) <= chat_tools.POST_CHARS
        assert not any(chat_tools._DIRECTIVE.match(ln) for ln in p.post.splitlines())
    total = sum(len(p.post or "") for p in parts)
    assert total >= first.post_chars * 0.98  # only whitespace at the cuts is lost


@needs_experiments
def test_get_experiment_notes_and_errors() -> None:
    rec = asyncio.run(chat_tools.get_experiment("rpe1-recovery"))
    assert isinstance(rec, chat_tools.ExperimentResult)
    assert rec.note and chat_tools.RECOVERY_NOTE in rec.note and "stub" in rec.note
    exp1 = asyncio.run(chat_tools.get_experiment("rpe1-exp1"))
    assert isinstance(exp1, chat_tools.ExperimentResult)
    assert exp1.post and "5,775" in exp1.post
    assert exp1.note and chat_tools.RPE1_EXP1_NOTE in exp1.note and "draft" in exp1.note
    overview = asyncio.run(chat_tools.get_experiment("rpe1-exp4-cdkn1a"))
    assert isinstance(overview, chat_tools.ExperimentResult)
    assert overview.post is None
    assert overview.note and "cell-states" in overview.note
    bad = asyncio.run(chat_tools.get_experiment("rpe1 exp4"))
    assert isinstance(bad, ToolError)
    assert "rpe1-exp4-cdkn1a" in bad.suggestions
    bad_page = asyncio.run(chat_tools.get_experiment("rpe1-exp4-cdkn1a", "../x"))
    assert isinstance(bad_page, ToolError)
    assert bad_page.suggestions == ["cell-states"]


def test_strip_directives() -> None:
    md = "Intro.\n\n::dose-rates\n\n:::chart{a=1 b=2}\nCaption.\n:::\n\nEnd."
    assert chat_tools._strip_directives(md) == "Intro.\n\nCaption.\n\nEnd."


@needs_experiments
@pytest.mark.parametrize(
    ("args", "n_min", "noted"),
    [({}, 10, False), ({"status": ""}, 10, False), ({"status": "draft"}, 1, False)],
)
def test_list_experiments_status_argument(
    args: dict[str, Any], n_min: int, noted: bool
) -> None:
    # Qwen passed status="" and status="published" to the no-argument version.
    def model(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        if any(isinstance(m, ModelResponse) for m in messages):
            return ModelResponse(parts=[TextPart("done")])
        return ModelResponse(
            parts=[ToolCallPart("list_experiments", args, tool_call_id="c")]
        )

    agent = Agent(FunctionModel(model), tools=[chat_tools.list_experiments])
    result = agent.run_sync("q")
    [out] = [
        p.content
        for m in result.all_messages()
        if isinstance(m, ModelRequest)
        for p in m.parts
        if isinstance(p, ToolReturnPart)
    ]
    assert isinstance(out, chat_tools.ExperimentListResult)
    assert len(out.experiments) >= n_min
    assert (out.note is not None) == noted
    if args.get("status"):
        assert {e.status for e in out.experiments} == {args["status"]}


@needs_experiments
def test_list_experiments_empty_status_explains() -> None:
    data = chat_tools._experiments_data()
    assert data is not None
    if any(e["status"] == "published" for e in data["experiments"]):
        pytest.skip("an experiment is published now")
    r = asyncio.run(chat_tools.list_experiments("published"))
    assert isinstance(r, chat_tools.ExperimentListResult)
    assert r.experiments == []
    assert r.note and "Statuses present" in r.note


# ---------------------------------------------------------------------------
# Chart focus: the mark a chat chart opens on (CHART_INTERACTION_PLAN.md, B)
# ---------------------------------------------------------------------------


def _expr_row(
    dose: str | None, week: int, lfc: float | None, padj: float | None
) -> Any:
    return expression.ExpressionRow(
        gene="G",
        baseMean=1.0,
        log2FoldChange=lfc,
        lfcSE=0.1,
        stat=None,
        pvalue=None,
        padj=padj,
        condition=None,
        dose=dose,
        week=week,
    )


def _study(dataset_id: str, rows: list[Any]) -> Any:
    return expression.StudyExpressionResult(
        study_id="s",
        study_name=dataset_id,
        cell_type=None,
        dataset_id=dataset_id,
        gene="G",
        rows=rows,
        x_axis="week",
        grouping="dose",
    )


def test_gene_focus_is_largest_significant_change_across_studies() -> None:
    focus = chat_tools._gene_focus(
        [
            _study("a", [_expr_row("dA", 1, 3.0, 0.2), _expr_row("dB", 2, -1.5, 0.01)]),
            _study(
                "b", [_expr_row("dJ", 9, -2.5, 0.001), _expr_row("dF", 1, 0.5, 0.04)]
            ),
        ]
    )
    # dA week 1 has the biggest change but is not significant.
    assert focus == chat_tools.ChartFocus(dataset_id="b", dose="dJ", week=9)


def test_gene_focus_is_none_without_significant_rows() -> None:
    assert chat_tools._gene_focus([_study("a", [_expr_row("dA", 1, 3.0, 0.5)])]) is None


def test_gene_focus_handles_single_contrast_rows() -> None:
    focus = chat_tools._gene_focus([_study("ko", [_expr_row(None, 4, 1.2, 0.001)])])
    assert focus == chat_tools.ChartFocus(dataset_id="ko", dose=None, week=4)


def test_pathway_focus_uses_fdr_and_abs_nes() -> None:
    def prow(dose: str, week: int, nes: float, fdr: float) -> Any:
        return pathway.PathwayRow(dose=dose, week=week, nes=nes, fdr=fdr)

    study = pathway.PathwayStudyResult(
        study_name="x",
        cell_type=None,
        dataset_id="x",
        x_axis="week",
        grouping="dose",
        rows=[
            prow("dA", 1, 2.9, 0.3),
            prow("dB", 3, -2.1, 0.01),
            prow("dC", 5, 1.8, 0.02),
        ],
    )
    assert chat_tools._pathway_focus([study]) == chat_tools.ChartFocus(
        dataset_id="x", dose="dB", week=3
    )


def test_scrna_gene_focus_ignores_padj() -> None:
    def grow(dose: str, phase: str, fc: float, padj: float) -> Any:
        return scrna.GeneRow(
            phase=phase,
            dose=dose,
            avg_log2fc=fc,
            pct_ko=0.5,
            pct_wt=0.5,
            p_val_adj=padj,
        )

    rows = [grow("0", "G1", 0.4, 1e-9), grow("C", "S", -0.9, 0.8)]
    assert chat_tools._scrna_gene_focus(rows) == chat_tools.ChartFocus(
        dose="C", phase="S"
    )
    assert chat_tools._scrna_gene_focus([]) is None


def test_scrna_pathway_focus_needs_significance() -> None:
    def prow(dose: str, phase: str, nes: float, padj: float) -> Any:
        return scrna.PathwayRow(dose=dose, phase=phase, nes=nes, padj=padj)

    rows = [prow("A", "G1", 2.5, 0.2), prow("B", "S", -1.9, 0.01)]
    assert chat_tools._scrna_pathway_focus(rows) == chat_tools.ChartFocus(
        dose="B", phase="S"
    )
    assert chat_tools._scrna_pathway_focus(rows[:1]) is None
