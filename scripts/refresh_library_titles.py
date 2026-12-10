"""Replace filename-style Library titles with each document's own title.

    uv run python scripts/refresh_library_titles.py           # show changes
    uv run python scripts/refresh_library_titles.py --write   # save them

Reads the files under ../lucid_documents (the directory the app serves at
/static) and updates lucid_rag/app/documents_catalog.json:
- HTML: the first <h1>, else <title>;
- DOCX: the Title in the document properties (docProps/core.xml).
PDFs are listed but left alone (reading them would need a PDF library);
edit their titles in the catalog by hand.
Standard library only.
"""

from __future__ import annotations

import html
import json
import re
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree

REPO = Path(__file__).resolve().parents[1]
CATALOG = REPO / "lucid_rag" / "app" / "documents_catalog.json"
DOCS = REPO.parent / "lucid_documents"


def _clean(text: str) -> str:
    text = html.unescape(re.sub(r"<[^>]+>", "", text))
    return re.sub(r"\s+", " ", text).strip(" *#")


def html_title(path: Path) -> str:
    raw = path.read_text(encoding="utf-8", errors="replace")
    for tag in ("h1", "title"):
        m = re.search(rf"<{tag}[^>]*>(.*?)</{tag}>", raw, re.S | re.I)
        if m and _clean(m.group(1)):
            return _clean(m.group(1))
    return ""


def docx_title(path: Path) -> str:
    try:
        with zipfile.ZipFile(path) as z:
            core = ElementTree.fromstring(z.read("docProps/core.xml"))
    except (KeyError, zipfile.BadZipFile, ElementTree.ParseError):
        return ""
    node = core.find("{http://purl.org/dc/elements/1.1/}title")
    return _clean(node.text or "") if node is not None else ""


def main() -> int:
    write = "--write" in sys.argv[1:]
    if not DOCS.is_dir():
        print(f"Documents not found at {DOCS}", file=sys.stderr)
        return 1
    catalog = json.loads(CATALOG.read_text(encoding="utf-8"))
    changed = 0
    for category in catalog["categories"]:
        for doc in category["documents"]:
            path = DOCS / doc["path"].removeprefix("/static/")
            kind = doc.get("type")
            if not path.is_file():
                print(f"missing file: {path}")
                continue
            if kind == "html":
                title = html_title(path)
            elif kind == "docx":
                title = docx_title(path)
            else:
                print(f"left as is ({kind}): {doc['title']}")
                continue
            if title and title != doc["title"]:
                print(f"{doc['title']}\n  -> {title}")
                doc["title"] = title
                changed += 1
    if write and changed:
        CATALOG.write_text(
            json.dumps(catalog, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
        )
    verb = "Updated" if write else "Would update"
    print(f"{verb} {changed} title(s).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
