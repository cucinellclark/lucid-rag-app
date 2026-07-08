"""Regression tests for DOI extraction in the reference resolver.

Guards the fix for the markdown-link over-capture bug: a DOI written inline as
`[10.x/y](https://doi.org/10.x/y)` must not swallow the trailing URL.
"""

import sys
from pathlib import Path

import pytest

# resolve_references lives in scripts/ and imports firecrawl at module load.
pytest.importorskip("firecrawl")
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))

import resolve_references as rr  # noqa: E402


def test_markdown_link_doi_does_not_swallow_url():
    text = "See [10.3390/genes12060845](https://doi.org/10.3390/genes12060845) for details."
    assert rr.extract_doi(text) == "10.3390/genes12060845"


def test_bare_doi_is_unchanged():
    assert rr.extract_doi("doi:10.1038/emm.2007.2") == "10.1038/emm.2007.2"


def test_doi_with_parentheses_is_preserved():
    # Some valid DOIs (e.g. Elsevier) contain parentheses; they must survive.
    assert rr.extract_doi("10.1016/S0140-6736(00)12345-6.") == "10.1016/S0140-6736(00)12345-6"


def test_truncated_doi_has_no_recoverable_suffix():
    # "10.5772/" with no article id after the slash: nothing valid to extract.
    assert rr.extract_doi("10.5772/](http://dx.doi.org/10.5772/") == ""
