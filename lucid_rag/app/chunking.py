"""Cleaning and token-window chunking for the OCR'd `.mmd` documents.

The goal is small, self-contained chunks (heading + a few paragraphs) so the
highlighting agent has little text to ground against. We pack paragraphs greedily
up to `chunk_tokens`, carry a small tail as overlap, and prepend the nearest
heading to each chunk for context.
"""

from __future__ import annotations

import re
from typing import TypedDict

import tiktoken


class Chunk(TypedDict):
    chunk_index: int
    text: str


# cl100k_base matches text-embedding-3-* tokenization; used only for sizing.
_ENC = tiktoken.get_encoding("cl100k_base")

_HEADING_RE = re.compile(r"^#{1,6}\s+\S")
_MATH_INLINE_RE = re.compile(r"\\\((.*?)\\\)", re.S)
_MATH_DISPLAY_RE = re.compile(r"\\\[(.*?)\\\]", re.S)
_DOI_TAG_RE = re.compile(r"doi:\s*\S+", re.I)


def _ntok(s: str) -> int:
    return len(_ENC.encode(s))


def clean_mmd(text: str) -> str:
    """Light OCR cleanup. Deliberately minimal — we don't try to repair OCR noise."""
    # Unwrap Mathpix math delimiters, keeping the inner content.
    text = _MATH_INLINE_RE.sub(lambda m: m.group(1), text)
    text = _MATH_DISPLAY_RE.sub(lambda m: m.group(1), text)
    # Drop trailing figure-caption DOI tags like "doi:10.1371/....g001".
    text = _DOI_TAG_RE.sub("", text)
    # Normalize whitespace.
    text = re.sub(r"[ \t]+\n", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def clean_text(text: str) -> str:
    """Light cleanup for raw-text (non-Mathpix) corpora, e.g. `.txt`.

    Collapses trailing whitespace and runs of blank lines only. Unlike `clean_mmd`
    it makes no Mathpix-specific edits (no math-delimiter unwrapping, no DOI-tag
    stripping), so plain prose passes through untouched.
    """
    text = re.sub(r"[ \t]+\n", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _split_oversized(para: str, max_tokens: int, overlap: int) -> list[str]:
    """Split a single over-long paragraph into overlapping token windows."""
    toks = _ENC.encode(para)
    step = max(1, max_tokens - overlap)
    out: list[str] = []
    for i in range(0, len(toks), step):
        out.append(_ENC.decode(toks[i : i + max_tokens]))
        if i + max_tokens >= len(toks):
            break
    return out


def _emit(units: list[tuple[str, str]]) -> str:
    """Render a list of (heading, paragraph) units into one chunk string."""
    heading = units[0][0]
    body = "\n\n".join(p for _, p in units)
    return f"{heading}\n\n{body}" if heading else body


def chunk_document(
    text: str,
    *,
    chunk_tokens: int = 500,
    chunk_overlap: int = 75,
) -> list[Chunk]:
    """Chunk already-cleaned document text.

    Returns a list of ``{"chunk_index": int, "text": str}`` in document order.
    """
    # Split into paragraphs, tracking the nearest heading as running context.
    units: list[tuple[str, str]] = []
    heading = ""
    for block in re.split(r"\n\s*\n", text):
        b = block.strip()
        if not b:
            continue
        if _HEADING_RE.match(b) and _ntok(b) < 30:
            heading = b.lstrip("#").strip()
            continue
        units.append((heading, b))

    # Break up any paragraph larger than a whole chunk.
    expanded: list[tuple[str, str]] = []
    for h, p in units:
        if _ntok(p) > chunk_tokens:
            expanded.extend(
                (h, piece) for piece in _split_oversized(p, chunk_tokens, chunk_overlap)
            )
        else:
            expanded.append((h, p))

    chunks: list[str] = []
    cur: list[tuple[str, str]] = []
    cur_tokens = 0
    for h, p in expanded:
        ptok = _ntok(p)
        if cur and cur_tokens + ptok > chunk_tokens:
            chunks.append(_emit(cur))
            # Carry a small tail as overlap into the next chunk.
            carry: list[tuple[str, str]] = []
            ctok = 0
            for hh, pp in reversed(cur):
                t = _ntok(pp)
                if ctok + t > chunk_overlap:
                    break
                carry.insert(0, (hh, pp))
                ctok += t
            cur, cur_tokens = carry, ctok
        cur.append((h, p))
        cur_tokens += ptok

    if cur:
        chunks.append(_emit(cur))

    return [{"chunk_index": i, "text": t} for i, t in enumerate(chunks)]
