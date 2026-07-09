"""DOI parsing helpers.

Deliberately free of scraping/network dependencies (no firecrawl, httpx, etc.) so they
can be imported and unit-tested on their own, without pulling in the reference resolver.
"""

from __future__ import annotations

import re

# DOI syntax per Crossref recommendation; trailing junk is trimmed afterwards.
# Square brackets are excluded so a DOI written as a markdown link — [10.x/y](https://
# doi.org/10.x/y) — stops at the `]` instead of swallowing the trailing URL. Parentheses
# are kept, since some valid DOIs contain them (e.g. 10.1016/S0140-6736(00)12345-6).
DOI_RE = re.compile(r"10\.\d{4,9}/[^\s\"'<>{}\[\]]+", re.IGNORECASE)

# Common OCR/URL trailing artifacts to strip off a captured DOI.
DOI_TRAILING = ".,;:)]}>\"'"

# PLOS/PMC-style asset suffixes appended to an article DOI for a figure (.g001),
# table (.t001), supplement (.s001) or equation (.e001). We want the article DOI.
DOI_ASSET_SUFFIX_RE = re.compile(r"\.[gtse]\d{2,}$", re.IGNORECASE)


def clean_doi(raw: str) -> str:
    """Trim trailing OCR/URL artifacts and asset suffixes off a captured DOI."""
    doi = raw.strip().rstrip(DOI_TRAILING)
    # Cut at the first URL query/fragment or parenthesised OCR artifact. PDF landing
    # pages often glue `&domain=pdf&date=...` or a `(0123456789().,-vol...)` counter
    # string onto the DOI; neither is part of the identifier.
    doi = re.split(r"[?&#]", doi, maxsplit=1)[0]
    # Only the specific "(0123456789().,-vol...)" OCR counter artifact, not any
    # parenthesised run of digits -- valid DOIs legitimately contain parentheses
    # with digits (e.g. 10.1016/S0140-6736(00)12345-6).
    doi = re.split(r"\(0123456789", doi, maxsplit=1)[0]
    # OCR sometimes glues the literal word "doi" onto the end (e.g. ...A3158doi).
    # Require it to follow a digit so a legitimate suffix ending in "doi" (e.g.
    # 10.1234/abcdoi) or a ".doi" tail is not eaten.
    doi = re.sub(r"(?<=\d)doi$", "", doi, flags=re.IGNORECASE)
    doi = doi.rstrip(DOI_TRAILING)
    doi = DOI_ASSET_SUFFIX_RE.sub("", doi)
    return doi


def extract_doi(text: str) -> str:
    """Return the first clean DOI found in `text`, or "" if none."""
    m = DOI_RE.search(text)
    return clean_doi(m.group(0)) if m else ""
