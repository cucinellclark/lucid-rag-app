from lucid_rag.app.chunking import chunk_document, clean_mmd


def test_clean_mmd_strips_math_and_doi_tags() -> None:
    raw = (
        "The rate \\(\\beta\\) rose \\[E=mc^2\\] sharply. "
        "doi:10.1371/journal.pone.0006611.g001"
    )
    cleaned = clean_mmd(raw)
    assert "\\(" not in cleaned and "\\[" not in cleaned
    assert "\\beta" in cleaned  # inner math content is kept
    assert "E=mc^2" in cleaned
    assert "doi:" not in cleaned


def test_clean_mmd_collapses_blank_lines() -> None:
    assert clean_mmd("a\n\n\n\n\nb") == "a\n\nb"


def test_chunk_document_windows_and_overlap() -> None:
    # Build a long document that must split into multiple chunks.
    paras = [f"Paragraph number {i} " + "word " * 60 for i in range(20)]
    text = "## Methods\n\n" + "\n\n".join(paras)

    chunks = chunk_document(text, chunk_tokens=200, chunk_overlap=40)

    assert len(chunks) > 1
    assert [c["chunk_index"] for c in chunks] == list(range(len(chunks)))
    # Heading context is prepended to chunks.
    assert chunks[0]["text"].startswith("Methods")
    # Consecutive chunks overlap: a paragraph label is shared across a boundary.
    labels = [
        {
            f"Paragraph number {i}"
            for i in range(20)
            if f"Paragraph number {i}" in c["text"]
        }
        for c in chunks
    ]
    assert any(labels[i] & labels[i + 1] for i in range(len(labels) - 1))


def test_chunk_document_splits_oversized_paragraph() -> None:
    huge = "sentence " * 2000  # far larger than one chunk
    chunks = chunk_document(huge, chunk_tokens=200, chunk_overlap=40)
    assert len(chunks) > 1


def test_chunk_document_empty() -> None:
    assert chunk_document("   ") == []
