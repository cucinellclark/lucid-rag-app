"""Smoke test for retrieval grouping against a real (tiny) LanceDB table.

Uses deterministic 8-d vectors and a fake query embedder, so it needs no gateway.
"""

from pathlib import Path
from typing import Any

import lancedb
import pytest

import lucid_rag.app.retrieval as retrieval
from lucid_rag.app.config import get_settings


def _rec(hash_: str, idx: int, vector: list[float]) -> dict[str, Any]:
    return {
        "id": f"{hash_}:{idx}",
        "hash": hash_,
        "chunk_index": idx,
        "text": f"chunk {idx} of paper {hash_}",
        "title": f"Paper {hash_}",
        "authors": "A. Author",
        "year": "2020",
        "doi": f"10.1/{hash_}",
        "doi_url": f"https://doi.org/10.1/{hash_}",
        "citation": "",
        "vector": vector,
    }


@pytest.fixture
def fake_table(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Any:
    db = lancedb.connect(str(tmp_path / "db"))
    rows = [
        _rec("A", 0, [1.0, 0, 0, 0, 0, 0, 0, 0]),
        _rec("A", 1, [0.8, 0.2, 0, 0, 0, 0, 0, 0]),
        _rec("B", 0, [0, 1.0, 0, 0, 0, 0, 0, 0]),
        _rec("B", 1, [0, 0.9, 0.1, 0, 0, 0, 0, 0]),
        _rec("C", 0, [0, 0, 1.0, 0, 0, 0, 0, 0]),
    ]
    tbl = db.create_table("chunks", data=rows)
    monkeypatch.setattr(retrieval, "_table", lambda: tbl)
    monkeypatch.setattr(retrieval, "embed_query", lambda q: [1.0, 0, 0, 0, 0, 0, 0, 0])
    return tbl


def test_search_groups_to_one_card_per_paper(fake_table: Any) -> None:
    hits = retrieval.search_papers("anything", top_k_papers=5)

    hashes = [h.hash for h in hits]
    assert len(hashes) == len(set(hashes)), "each paper should appear as a single card"
    assert hits[0].hash == "A", "query aligned to paper A's chunk should rank first"
    # Metadata is carried through onto the card.
    assert hits[0].title == "Paper A"
    assert hits[0].doi_url == "https://doi.org/10.1/A"
    assert 0.0 <= hits[0].score <= 1.0


def test_paper_carries_multiple_passages_best_first(fake_table: Any) -> None:
    hits = retrieval.search_papers("anything", top_k_papers=5)
    paper_a = next(h for h in hits if h.hash == "A")

    # Paper A has two chunks; both should be surfaced under the one card.
    assert len(paper_a.chunks) == 2
    # Passages are ordered best-first, and each carries a distinct chunk id.
    assert paper_a.chunks[0].score >= paper_a.chunks[1].score
    assert {c.id for c in paper_a.chunks} == {"A:0", "A:1"}
    # The card's headline score matches its best passage.
    assert paper_a.score == paper_a.chunks[0].score


def test_max_chunks_per_paper_is_configurable(
    fake_table: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    get_settings.cache_clear()
    monkeypatch.setenv("SEARCH_MAX_CHUNKS_PER_PAPER", "1")
    try:
        hits = retrieval.search_papers("anything", top_k_papers=5)
        paper_a = next(h for h in hits if h.hash == "A")
        assert len(paper_a.chunks) == 1, "cap should limit passages per paper"
        assert paper_a.chunks[0].id == "A:0", "the single best passage should survive"
    finally:
        get_settings.cache_clear()


def test_top_k_papers_limits_results(fake_table: Any) -> None:
    hits = retrieval.search_papers("anything", top_k_papers=2)
    assert len(hits) == 2
