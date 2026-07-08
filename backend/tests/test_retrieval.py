"""Smoke test for retrieval grouping against a real (tiny) LanceDB table.

Uses deterministic 8-d vectors and a fake query embedder, so it needs no gateway.
"""

import lancedb
import pytest

import backend.app.retrieval as retrieval


def _rec(hash_: str, idx: int, vector: list[float]) -> dict:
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
def fake_table(tmp_path, monkeypatch):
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


def test_search_groups_to_one_hit_per_paper(fake_table):
    hits = retrieval.search_papers("anything", top_k_papers=5)

    hashes = [h.hash for h in hits]
    assert len(hashes) == len(set(hashes)), "each paper should appear at most once"
    assert hits[0].hash == "A", "query aligned to paper A's chunk should rank first"
    # Metadata is carried through onto the card.
    assert hits[0].title == "Paper A"
    assert hits[0].doi_url == "https://doi.org/10.1/A"
    assert 0.0 <= hits[0].score <= 1.0


def test_top_k_papers_limits_results(fake_table):
    hits = retrieval.search_papers("anything", top_k_papers=2)
    assert len(hits) == 2
