"""Regression tests for DOI extraction.

Guards the fix for the markdown-link over-capture bug: a DOI written inline as
`[10.x/y](https://doi.org/10.x/y)` must not swallow the trailing URL.
"""

from utils.doi import extract_doi


def test_markdown_link_doi_does_not_swallow_url() -> None:
    text = "See [10.3390/genes12060845](https://doi.org/10.3390/genes12060845) here."
    assert extract_doi(text) == "10.3390/genes12060845"


def test_bare_doi_is_unchanged() -> None:
    assert extract_doi("doi:10.1038/emm.2007.2") == "10.1038/emm.2007.2"


def test_doi_with_parentheses_is_preserved() -> None:
    # Some valid DOIs (e.g. Elsevier) contain parentheses; they must survive.
    assert (
        extract_doi("10.1016/S0140-6736(00)12345-6.") == "10.1016/S0140-6736(00)12345-6"
    )


def test_truncated_doi_has_no_recoverable_suffix() -> None:
    # "10.5772/" with no article id after the slash: nothing valid to extract.
    assert extract_doi("10.5772/](http://dx.doi.org/10.5772/") == ""
