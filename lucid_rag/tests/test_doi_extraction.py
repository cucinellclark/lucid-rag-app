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


def test_glued_doi_word_after_digit_is_stripped() -> None:
    # OCR glues the literal word "doi" straight onto a digit-terminated suffix.
    assert extract_doi("10.1021/jacs.0c00000A3158doi") == "10.1021/jacs.0c00000A3158"


def test_legit_suffix_ending_in_doi_is_preserved() -> None:
    # "doi" following a letter is part of the identifier, not an OCR artifact.
    assert extract_doi("10.1234/abcdoi") == "10.1234/abcdoi"


def test_dot_doi_tail_is_preserved() -> None:
    # A ".doi" tail (preceded by a letter, not a digit) must survive intact.
    assert extract_doi("10.5334/joctm.doi") == "10.5334/joctm.doi"


def test_parenthesised_digits_are_not_truncated() -> None:
    # Only the "(0123456789...)" OCR counter is stripped; other parenthesised
    # digit runs belong to the DOI.
    assert extract_doi("10.1000/foo(123456)bar") == "10.1000/foo(123456)bar"


def test_ocr_counter_artifact_is_stripped() -> None:
    # The Springer/Nature "(0123456789().,-vol...)" counter is not part of the DOI.
    assert (
        extract_doi("10.1093/nar/gkk1234(0123456789().,-vol)") == "10.1093/nar/gkk1234"
    )
