#!/usr/bin/env python3
"""Resolve paper references (citation + DOI) for a corpus of hashed .mmd files.

Each file in the input directory is an OCR/Mathpix markdown conversion of a paper
PDF, named by a content hash. Many carry a DOI inline; roughly half do not. This
script:

  1. Parses title / authors / any inline DOI from each document.
  2. When the DOI is missing (or --search-all), uses Firecrawl /search on the
     title (+ first author) to locate the paper's landing page and extract a DOI.
  3. Formats a canonical citation from the DOI via Crossref (free, no key).
  4. Optionally re-scrapes the resolved landing page with Firecrawl into
     all_markdown_v2/<hash>.md, to compare against the original OCR.
  5. Writes an incremental CSV mapping hash -> title, authors, doi, citation, ...

The Firecrawl API key is read from a .env file (FIRECRAWL_API_KEY=...).

Examples
--------
    # Dry test on the first 5 files, no re-scraping:
    python scripts/resolve_references.py --top-n 5 --no-rescrape

    # Full run:
    python scripts/resolve_references.py

    # Re-search every file (even ones that already have a DOI) and re-scrape:
    python scripts/resolve_references.py --search-all
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import re
import sys
from contextlib import AsyncExitStack
from pathlib import Path
from typing import Any, TextIO
from urllib.parse import quote

import httpx
from firecrawl import AsyncFirecrawl
from firecrawl.v2.types import Document, SearchResultWeb
from pydantic import BaseModel, ConfigDict, Field
from pydantic_settings import BaseSettings, SettingsConfigDict
from tenacity import (
    RetryCallState,
    retry,
    retry_if_exception_type,
    stop_after_attempt,
)

from utils.doi import clean_doi, extract_doi

# --------------------------------------------------------------------------- #
# Config / constants
# --------------------------------------------------------------------------- #

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_INPUT = REPO_ROOT / "corpus" / "all_markdown"
DEFAULT_OUTPUT = REPO_ROOT / "corpus" / "all_markdown_v2"
DEFAULT_CSV = REPO_ROOT / "corpus" / "references.csv"
DEFAULT_ENV = REPO_ROOT / ".env"

CROSSREF_WORK_URL = "https://api.crossref.org/works/{doi}"
CROSSREF_QUERY_URL = "https://api.crossref.org/works"

USER_AGENT = "corpus-reference-resolver/1.0 (+https://github.com/; mailto:{mailto})"


# --------------------------------------------------------------------------- #
# Data model
# --------------------------------------------------------------------------- #


class Row(BaseModel):
    """One output CSV row."""

    hash: str = ""
    title: str = ""
    authors: str = ""
    year: str = ""  # publication year (from Crossref)
    metadata_source: str = ""  # crossref | document | ""  (origin of title/authors)
    doi: str = ""
    doi_source: str = ""  # document | firecrawl | crossref | ""
    doi_verified: str = ""  # verified | mismatch | unchecked | ""
    citation: str = ""
    citation_source: str = ""  # crossref | document | ""
    source_url: str = ""  # landing page used for the v2 scrape
    v2_scraped: str = ""  # relative path if re-scraped, else ""
    status: str = ""  # ok | no-title | not-found | error:...
    notes: str = ""

    @staticmethod
    def field_names() -> list[str]:
        return list(Row.model_fields.keys())


class CrossrefAuthor(BaseModel):
    model_config = ConfigDict(extra="ignore")
    family: str = ""
    given: str = ""


class CrossrefDate(BaseModel):
    model_config = ConfigDict(extra="ignore")
    date_parts: list[list[int | None]] = Field(default_factory=list, alias="date-parts")

    @property
    def year(self) -> str:
        if self.date_parts and self.date_parts[0] and self.date_parts[0][0]:
            return str(self.date_parts[0][0])
        return ""


class CrossrefWork(BaseModel):
    """The subset of a Crossref work record we use to format a citation."""

    model_config = ConfigDict(populate_by_name=True, extra="ignore")
    title: list[str] = Field(default_factory=list)
    container_title: list[str] = Field(default_factory=list, alias="container-title")
    author: list[CrossrefAuthor] = Field(default_factory=list)
    volume: str = ""
    issue: str = ""
    page: str = ""
    doi: str = Field("", alias="DOI")
    published_print: CrossrefDate | None = Field(None, alias="published-print")
    published_online: CrossrefDate | None = Field(None, alias="published-online")
    published: CrossrefDate | None = None
    issued: CrossrefDate | None = None

    @property
    def main_title(self) -> str:
        return self.title[0] if self.title else ""

    @property
    def year(self) -> str:
        for date in (
            self.published_print,
            self.published_online,
            self.published,
            self.issued,
        ):
            if date and date.year:
                return date.year
        return ""


# --------------------------------------------------------------------------- #
# Settings (.env via pydantic-settings)
# --------------------------------------------------------------------------- #


class Settings(BaseSettings):
    """Reads FIRECRAWL_API_KEY / CROSSREF_MAILTO from the environment or a .env file.

    firecrawl_api_key is required (min_length=1) so a missing/empty key surfaces as
    a ValidationError rather than a downstream 401.
    """

    model_config = SettingsConfigDict(env_file_encoding="utf-8", extra="ignore")
    firecrawl_api_key: str = Field(min_length=1)
    crossref_mailto: str = ""


# --------------------------------------------------------------------------- #
# Document parsing
# --------------------------------------------------------------------------- #


def looks_like_byline(line: str) -> bool:
    """Heuristic: a byline is a short-ish line of comma-separated capitalized names."""
    if not line or line.startswith("#"):
        return False
    if len(line) > 400:
        return False
    lowered = line.lower()
    if lowered.startswith(("abstract", "introduction", "keywords", "doi")):
        return False
    # Needs at least one capitalized word; author lines usually have commas or "and".
    has_cap = bool(re.search(r"[A-Z][a-z]+", line))
    return has_cap


def strip_markup(text: str) -> str:
    """Lightly de-noise a title/byline line from Mathpix markdown."""
    text = re.sub(r"\\\((.*?)\\\)", r"\1", text)  # inline LaTeX \( .. \)
    text = re.sub(r"[*_`#]+", "", text)  # md emphasis / headings
    text = re.sub(r"\s+", " ", text).strip()
    return text


def parse_document(path: Path) -> tuple[str, str, str]:
    """Return (title, authors, inline_doi) best-effort from a .mmd file.

    We only need the head of the file for title/authors; DOI may appear anywhere,
    so we scan a generous prefix for it.
    """
    text = path.read_text(encoding="utf-8", errors="replace")
    head = text[:20000]

    lines = [ln.rstrip() for ln in text.splitlines()]
    # Non-empty lines with their index.
    idx_nonempty = [(i, ln.strip()) for i, ln in enumerate(lines) if ln.strip()]

    title = ""
    title_pos = -1
    # Prefer the first top-level heading that isn't a section word.
    for i, ln in idx_nonempty[:15]:
        if ln.startswith("#"):
            candidate = strip_markup(ln.lstrip("#").strip())
            if candidate and candidate.lower() not in {
                "abstract",
                "introduction",
                "summary",
                "highlights",
            }:
                title, title_pos = candidate, i
                break
    if not title and idx_nonempty:
        # Fall back to the first non-empty line (some files have a plain title line).
        i, ln = idx_nonempty[0]
        title, title_pos = strip_markup(ln), i

    # Authors: first plausible byline after the title and before an Abstract heading.
    authors = ""
    for i, ln in idx_nonempty:
        if i <= title_pos:
            continue
        stripped = strip_markup(ln)
        if re.match(r"^#+\s*abstract", ln, re.IGNORECASE):
            break
        if looks_like_byline(stripped):
            authors = stripped
            break
        # Stop scanning if we've clearly entered body text.
        if i - title_pos > 8:
            break

    inline_doi = extract_doi(head) or extract_doi(text)
    return title, authors, inline_doi


def first_author_surname(authors: str) -> str:
    if not authors:
        return ""
    first = re.split(r",|\band\b|;|&", authors)[0].strip()
    # Drop trailing affiliation digits/markers, keep the last word as surname.
    first = re.sub(r"[\d\*†‡]+", "", first).strip()
    parts = first.split()
    return parts[-1] if parts else ""


# --------------------------------------------------------------------------- #
# Firecrawl helpers (official firecrawl-py SDK)
# --------------------------------------------------------------------------- #


def result_fields(res: SearchResultWeb | Document) -> tuple[str, str, str]:
    """Normalize a Firecrawl search result to (url, title, description).

    Results are SearchResultWeb by default, or Document when the search was run
    with scrape_options — the two carry the same information in different shapes.
    """
    if isinstance(res, Document):
        meta = res.metadata
        if meta is None:
            return "", "", ""
        return (
            meta.source_url or meta.url or "",
            meta.title or "",
            meta.description or "",
        )
    return (res.url, res.title or "", res.description or "")


def doi_from_search_results(
    results: list[SearchResultWeb | Document],
) -> tuple[str, str]:
    """Return (doi, source_url) mined from Firecrawl search results, or ("", url)."""
    best_url = result_fields(results[0])[0] if results else ""
    for res in results:
        url, title, description = result_fields(res)
        # doi.org URLs are the strongest signal.
        m = re.search(r"doi\.org/(10\.\d{4,9}/[^\s\"'<>?#]+)", url, re.IGNORECASE)
        if m:
            return clean_doi(m.group(1)), url
        doi = extract_doi(" ".join((url, title, description)))
        if doi:
            return doi, url or best_url
    return "", best_url


# --------------------------------------------------------------------------- #
# Crossref (citation formatting + optional DOI-by-title fallback)
# --------------------------------------------------------------------------- #


def crossref_headers(mailto: str) -> dict[str, str]:
    return {"User-Agent": USER_AGENT.format(mailto=mailto or "anonymous@example.com")}


class _CrossrefRateLimitError(Exception):
    """Raised on an HTTP 429 so tenacity retries and honours any Retry-After."""

    def __init__(self, retry_after: float = 0.0) -> None:
        super().__init__("crossref rate limited")
        self.retry_after = retry_after


def _parse_retry_after(value: str) -> float:
    """Seconds from a Retry-After header, or 0 if it is absent/an HTTP-date.

    Crossref sends integer seconds; the HTTP-date form would raise here, so we
    fall back to tenacity's own backoff instead of crashing.
    """
    try:
        return max(0.0, float(value))
    except (TypeError, ValueError):
        return 0.0


def _crossref_wait(retry_state: RetryCallState) -> float:
    """Honour a 429 Retry-After when present, else exponential backoff (capped)."""
    exc = retry_state.outcome.exception() if retry_state.outcome else None
    if isinstance(exc, _CrossrefRateLimitError) and exc.retry_after > 0:
        return min(exc.retry_after, 10.0)
    attempt: int = retry_state.attempt_number
    return float(min(1.5 * (2 ** (attempt - 1)), 10.0))


# One retry policy for every Crossref GET: 3 attempts, backing off on transient
# network errors and 429s, re-raising the last error so callers can map it to None.
_crossref_retry = retry(
    reraise=True,
    stop=stop_after_attempt(3),
    wait=_crossref_wait,
    retry=retry_if_exception_type((httpx.HTTPError, _CrossrefRateLimitError)),
)


@_crossref_retry
async def _crossref_get(
    http: httpx.AsyncClient,
    url: str,
    mailto: str,
    params: dict[str, Any] | None = None,
) -> httpx.Response:
    r = await http.get(url, params=params, headers=crossref_headers(mailto))
    if r.status_code == 429:
        raise _CrossrefRateLimitError(
            _parse_retry_after(r.headers.get("Retry-After", ""))
        )
    return r


async def crossref_by_doi(
    http: httpx.AsyncClient, doi: str, mailto: str
) -> CrossrefWork | None:
    try:
        r = await _crossref_get(
            http, CROSSREF_WORK_URL.format(doi=quote(doi, safe="")), mailto
        )
        if r.status_code != 200:
            return None
        message = r.json().get("message")
        return CrossrefWork.model_validate(message) if message else None
    except (httpx.HTTPError, _CrossrefRateLimitError, ValueError):
        return None


async def crossref_by_title(
    http: httpx.AsyncClient, title: str, mailto: str
) -> CrossrefWork | None:
    # Guard against pathological OCR "titles" (raw .txt with no header structure can
    # yield the entire document), which would exceed Crossref's URL length limit.
    q_title = title[:512]
    try:
        r = await _crossref_get(
            http,
            CROSSREF_QUERY_URL,
            mailto,
            params={"query.bibliographic": q_title, "rows": 3},
        )
        if r.status_code != 200:
            return None
        items = r.json().get("message", {}).get("items", [])
        return CrossrefWork.model_validate(items[0]) if items else None
    except (httpx.HTTPError, _CrossrefRateLimitError, ValueError):
        return None


def format_citation(work: CrossrefWork) -> str:
    """Build a compact reference string from a Crossref work record."""

    def names() -> str:
        out = []
        for a in work.author:
            initials = "".join(p[0] + "." for p in a.given.split()) if a.given else ""
            out.append(f"{a.family} {initials}".strip() if a.family else a.given)
        out = [x for x in out if x]
        if len(out) > 8:
            out = out[:8] + ["et al."]
        return ", ".join(out)

    container = work.container_title[0] if work.container_title else ""

    bits = []
    if names():
        bits.append(names())
    if work.year:
        bits.append(f"({work.year})")
    if work.main_title:
        bits.append(work.main_title.rstrip(".") + ".")
    tail = container
    if work.volume:
        tail += f", {work.volume}"
        if work.issue:
            tail += f"({work.issue})"
    if work.page:
        tail += f", {work.page}"
    if tail:
        bits.append(tail.strip(", ") + ".")
    if work.doi:
        bits.append(f"https://doi.org/{work.doi}")
    return " ".join(bits).strip()


def crossref_authors(work: CrossrefWork) -> str:
    """Full 'Given Family, Given Family, ...' author list from a Crossref record."""
    names = []
    for a in work.author:
        full = " ".join(p for p in (a.given, a.family) if p).strip()
        if full:
            names.append(full)
    return ", ".join(names)


def titles_match(a: str, b: str) -> bool:
    def norm(s: str) -> str:
        return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()

    na, nb = norm(a), norm(b)
    if not na or not nb:
        return False
    # Token-overlap ratio against the shorter title.
    ta, tb = set(na.split()), set(nb.split())
    overlap = len(ta & tb) / max(1, min(len(ta), len(tb)))
    return overlap >= 0.7


# --------------------------------------------------------------------------- #
# Per-file processing
# --------------------------------------------------------------------------- #


async def firecrawl_doi_search(
    fc: AsyncFirecrawl,
    title: str,
    authors: str,
    args: argparse.Namespace,
) -> tuple[str, str, str]:
    """Run one Firecrawl search for a paper's DOI.

    Returns (doi, source_url, error). Any exception is captured into `error`
    rather than raised so a single bad query never kills the run.
    """
    query_bits = [title]
    surname = first_author_surname(authors)
    if surname:
        query_bits.append(surname)
    query = " ".join(query_bits)
    # Guard against pathological OCR "titles" (raw .txt with no header structure can
    # yield the entire document as the title), which would blow up the search URL.
    if len(query) > 512:
        query = query[:512]
    try:
        data = await fc.search(query, limit=args.search_limit)
        results = getattr(data, "web", None) or []
        doi, src_url = doi_from_search_results(results)
        return doi or "", src_url or "", ""
    except Exception as exc:  # noqa: BLE001 - SDK raises its own error types
        return "", "", str(exc)


async def process_file(
    path: Path,
    fc: AsyncFirecrawl | None,
    http: httpx.AsyncClient | None,
    args: argparse.Namespace,
) -> Row:
    h = path.stem
    row = Row(hash=h)
    try:
        title, authors, inline_doi = parse_document(path)
    except Exception as exc:  # noqa: BLE001 - want one bad file not to kill the run
        row.status = f"error:parse:{exc}"
        return row

    row.title = title
    row.authors = authors
    if title or authors:
        row.metadata_source = "document"

    if not title:
        row.status = "no-title"
        # No inline DOI and no title -> nothing to search on.
        if inline_doi:
            row.doi, row.doi_source, row.status = inline_doi, "document", "ok"
        return row

    # 1. DOI already in the document?
    if inline_doi:
        row.doi, row.doi_source = inline_doi, "document"

    # 2. Firecrawl search when DOI missing (or when forced with --search-all).
    if fc is not None and (args.search_all or not row.doi):
        doi, src_url, err = await firecrawl_doi_search(fc, title, authors, args)
        if src_url and not row.source_url:
            row.source_url = src_url
        if doi and not row.doi:
            row.doi, row.doi_source = doi, "firecrawl"
        if err:
            row.notes = (row.notes + f" firecrawl-search-error:{err}").strip()

    # 3. Crossref-by-title fallback for a DOI (optional).
    if http is not None and not row.doi and args.crossref_fallback:
        work = await crossref_by_title(http, title, args.mailto)
        if work and titles_match(title, work.main_title):
            row.doi, row.doi_source = work.doi, "crossref"

    # 4. Pull authoritative metadata + citation from the DOI via Crossref. Crossref's
    #    clean title/authors override the noisy OCR parse whenever available.
    #
    #    Verification: an inline (document-sourced) DOI is just "the first DOI in the
    #    first 20k chars" -- usually the paper's own, but occasionally a cited work's.
    #    We compare the DOI's Crossref title against the document's OCR title. On a
    #    mismatch we treat the inline DOI as suspect and, if Firecrawl is available,
    #    search for the correct DOI -- adopting it only if IT verifies.
    doc_title = (
        title  # OCR/document title, captured before Crossref overwrites row.title
    )
    if http is not None and row.doi and not args.no_crossref:
        work = await crossref_by_doi(http, row.doi, args.mailto)

        # Verify a document-sourced DOI before trusting it.
        if work and row.doi_source == "document":
            if titles_match(doc_title, work.main_title):
                row.doi_verified = "verified"
            else:
                row.doi_verified = "mismatch"
                row.notes = (row.notes + " inline-doi-title-mismatch").strip()
                # Try to recover the correct DOI via Firecrawl search.
                if fc is not None:
                    s_doi, s_url, err = await firecrawl_doi_search(
                        fc, doc_title, authors, args
                    )
                    if err:
                        row.notes = (
                            row.notes + f" firecrawl-search-error:{err}"
                        ).strip()
                    if s_doi and s_doi.lower() != row.doi.lower():
                        s_work = await crossref_by_doi(http, s_doi, args.mailto)
                        # Adopt the replacement only if IT verifies against the title.
                        if s_work and titles_match(doc_title, s_work.main_title):
                            row.notes = (
                                row.notes + f" replaced-inline-doi:{work.doi}"
                            ).strip()
                            row.doi, row.doi_source = s_doi, "firecrawl"
                            row.doi_verified = "verified"
                            work = s_work
                            if s_url:
                                row.source_url = s_url
        elif work and row.doi_source == "firecrawl":
            # A step-2 Firecrawl DOI is mined from search results with no title
            # check, so gate it here before trusting Crossref's metadata for it.
            if titles_match(doc_title, work.main_title):
                row.doi_verified = "verified"
            else:
                row.doi_verified = "mismatch"
                row.notes = (row.notes + " firecrawl-doi-title-mismatch").strip()
        elif work and row.doi_source == "crossref":
            # The crossref-by-title fallback already gated on a title match.
            row.doi_verified = "verified"

        # Only let Crossref's record override the document's own parsed title /
        # authors / year / citation when we actually trust the DOI. On an
        # unrecovered mismatch we keep the OCR metadata rather than clobbering it
        # with a cited work's record; the mismatch is recorded in doi_verified.
        if work and row.doi_verified == "verified":
            row.citation = format_citation(work)
            row.citation_source = "crossref"
            row.year = work.year
            if work.main_title:
                row.title = work.main_title
            crossref_names = crossref_authors(work)
            if crossref_names:
                row.authors = crossref_names
            if work.main_title or crossref_names:
                row.metadata_source = "crossref"
            if not row.source_url:
                row.source_url = f"https://doi.org/{row.doi}"
        elif not work and row.doi_source == "document":
            # Could not fetch Crossref metadata to confirm/deny the inline DOI.
            row.doi_verified = "unchecked"

    # Fall back to a doi.org URL for the scrape target if we have a DOI.
    if row.doi and not row.source_url:
        row.source_url = f"https://doi.org/{row.doi}"

    # 5. Re-scrape the landing page into all_markdown_v2.
    if fc is not None and not args.no_rescrape and row.source_url:
        try:
            doc = await fc.scrape(row.source_url, formats=["markdown"])
            markdown = getattr(doc, "markdown", "") or ""
            if markdown:
                out_path = args.output_dir / f"{h}.md"
                out_path.write_text(markdown, encoding="utf-8")
                row.v2_scraped = str(out_path.relative_to(REPO_ROOT))
        except Exception as exc:  # noqa: BLE001 - SDK raises its own error types
            row.notes = (row.notes + f" firecrawl-scrape-error:{exc}").strip()

    if row.doi:
        row.status = "ok"
    elif not row.status:
        row.status = "not-found"
    return row


# --------------------------------------------------------------------------- #
# CSV output (incremental / resumable)
# --------------------------------------------------------------------------- #


def load_done_hashes(csv_path: Path) -> set[str]:
    if not csv_path.exists():
        return set()
    done = set()
    with csv_path.open(newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r.get("hash"):
                done.add(r["hash"])
    return done


def open_csv_writer(csv_path: Path) -> tuple[TextIO, csv.DictWriter[str]]:
    exists = csv_path.exists()
    f = csv_path.open("a", newline="", encoding="utf-8")
    writer = csv.DictWriter(f, fieldnames=Row.field_names())
    if not exists:
        writer.writeheader()
        f.flush()
    return f, writer


# --------------------------------------------------------------------------- #
# CLI
# --------------------------------------------------------------------------- #


def parse_args(argv: list[str]) -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    p.add_argument(
        "--input-dir",
        type=Path,
        default=DEFAULT_INPUT,
        help=f"Directory of .mmd files (default: {DEFAULT_INPUT})",
    )
    p.add_argument(
        "--output-dir",
        type=Path,
        default=DEFAULT_OUTPUT,
        help=f"Directory for re-scraped markdown (default: {DEFAULT_OUTPUT})",
    )
    p.add_argument(
        "--csv",
        type=Path,
        default=DEFAULT_CSV,
        help=f"Output CSV path (default: {DEFAULT_CSV})",
    )
    p.add_argument(
        "--env",
        type=Path,
        default=DEFAULT_ENV,
        help=f".env file with FIRECRAWL_API_KEY (default: {DEFAULT_ENV})",
    )
    p.add_argument(
        "--top-n",
        type=int,
        default=None,
        help="Process only the first N files (for testing).",
    )
    p.add_argument("--glob", default="*.mmd", help="Filename glob (default: *.mmd)")
    p.add_argument(
        "--search-all",
        action="store_true",
        help="Firecrawl-search every file, even those with an inline DOI.",
    )
    p.add_argument(
        "--search-limit",
        type=int,
        default=5,
        help="Firecrawl search results per query (default: 5).",
    )
    p.add_argument(
        "--no-rescrape", action="store_true", help="Skip the all_markdown_v2 re-scrape."
    )
    p.add_argument(
        "--no-crossref",
        action="store_true",
        help="Do not format citations via Crossref.",
    )
    p.add_argument(
        "--crossref-fallback",
        dest="crossref_fallback",
        action="store_true",
        default=True,
        help="Use Crossref title search for a DOI when Firecrawl fails (default: on).",
    )
    p.add_argument(
        "--no-crossref-fallback",
        dest="crossref_fallback",
        action="store_false",
        help="Disable the Crossref DOI-by-title fallback.",
    )
    p.add_argument(
        "--mailto",
        default=None,
        help="Contact email for the Crossref polite pool (overrides CROSSREF_MAILTO).",
    )
    p.add_argument(
        "--concurrency",
        type=int,
        default=8,
        help="Max files processed concurrently (default: 8).",
    )
    p.add_argument(
        "--resume",
        action="store_true",
        help="Skip hashes already present in the output CSV.",
    )
    p.add_argument(
        "--offline",
        action="store_true",
        help="Parse documents only; no Firecrawl/Crossref network calls.",
    )
    return p.parse_args(argv)


async def process_all(
    files: list[Path],
    fc: AsyncFirecrawl | None,
    http: httpx.AsyncClient | None,
    args: argparse.Namespace,
    writer: csv.DictWriter[str],
    f_out: TextIO,
    total: int,
) -> dict[str, int]:
    """Run process_file over all files with bounded concurrency, writing each row
    to the CSV as it completes (out of order)."""
    counts: dict[str, int] = {"ok": 0, "not-found": 0, "no-title": 0, "error": 0}
    sem = asyncio.Semaphore(args.concurrency)

    async def worker(path: Path) -> Row:
        async with sem:
            try:
                return await process_file(path, fc, http, args)
            except Exception as exc:  # noqa: BLE001 - never let one file kill the run
                return Row(hash=path.stem, status=f"error:{exc}")

    tasks = [asyncio.create_task(worker(p)) for p in files]
    for completed, coro in enumerate(asyncio.as_completed(tasks), start=1):
        row = await coro
        writer.writerow(row.model_dump())
        f_out.flush()
        key = "error" if row.status.startswith("error") else row.status
        counts[key] = counts.get(key, 0) + 1
        print(
            f"[{completed}/{total}] {row.hash[:10]} {row.status:>10} "
            f"doi={row.doi or '-'} :: {row.title[:60]}"
        )
    return counts


async def run(args: argparse.Namespace) -> int:
    if not args.input_dir.is_dir():
        print(f"error: input dir not found: {args.input_dir}", file=sys.stderr)
        return 2

    # Offline mode makes no network calls, so it needs neither the API key nor mailto.
    fc: AsyncFirecrawl | None = None
    if not args.offline:
        # _env_file is a runtime kwarg; fields are populated from env/.env, not args.
        settings = Settings(_env_file=args.env if args.env.exists() else None)
        if args.mailto is None:
            args.mailto = settings.crossref_mailto
        fc = AsyncFirecrawl(api_key=settings.firecrawl_api_key)

    if not args.no_rescrape and not args.offline:
        args.output_dir.mkdir(parents=True, exist_ok=True)

    files = sorted(args.input_dir.glob(args.glob))
    if args.top_n is not None:
        files = files[: args.top_n]

    done = load_done_hashes(args.csv) if args.resume else set()
    if done:
        files = [f for f in files if f.stem not in done]

    total = len(files)
    print(
        f"Processing {total} file(s) from {args.input_dir} "
        f"(concurrency={args.concurrency})"
    )
    if args.offline:
        print("Running OFFLINE: parse-only, no network calls.")

    f_out, writer = open_csv_writer(args.csv)
    try:
        async with AsyncExitStack() as stack:
            http: httpx.AsyncClient | None = None
            if not args.offline:
                http = await stack.enter_async_context(httpx.AsyncClient(timeout=30.0))
            counts = await process_all(files, fc, http, args, writer, f_out, total)
    finally:
        f_out.close()

    print("\nDone. " + " ".join(f"{k}={v}" for k, v in counts.items() if v))
    print(f"CSV: {args.csv}")
    return 0


def main(argv: list[str]) -> int:
    return asyncio.run(run(parse_args(argv)))


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
