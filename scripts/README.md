# Reference resolver

`resolve_references.py` builds a CSV mapping each hashed `.mmd` file in the corpus
to its **citation** and **DOI**, and (optionally) re-scrapes each paper's landing
page into `corpus/all_markdown_v2/` for a cleaner copy than the original OCR.

## How it works

For every file it:

1. Parses the **title, authors, and any inline DOI** out of the document.
2. If the DOI is missing, runs a **Firecrawl `/search`** on the title + first
   author to find the paper's landing page and mine a DOI.
   (`--search-all` forces this even when a DOI is already present.)
3. Formats a canonical **citation via Crossref** from the DOI (free, no key).
   `--crossref-fallback`, on by default, also uses Crossref title search to find a
   DOI when Firecrawl comes up empty.
4. **Re-scrapes** the landing page with Firecrawl into
   `corpus/all_markdown_v2/<hash>.md` (disable with `--no-rescrape`).
5. Appends a row to the CSV (written incrementally, so runs are resumable).

## Setup

```bash
cp .env.example .env      # then paste your FIRECRAWL_API_KEY into .env
uv sync
```

## Usage

```bash
# Test on the first N files (recommended before a full run):
uv run scripts/resolve_references.py --top-n 10

# Parse-only, no network (sanity check the extraction):
uv run scripts/resolve_references.py --top-n 10 --offline --no-rescrape

# Full run:
uv run scripts/resolve_references.py

# Resume a partial run (skips hashes already in the CSV):
uv run scripts/resolve_references.py --resume
```

Key flags: `--top-n N` (limit for testing), `--concurrency N` (default 8, files
processed in parallel via asyncio), `--search-all`, `--no-rescrape`,
`--no-crossref-fallback`, `--mailto you@example.com` (Crossref polite pool),
`--offline`. See `--help` for the full list.

## Output

`corpus/references.csv` columns:

| column | meaning |
|---|---|
| `hash` | filename stem |
| `title`, `authors` | clean values from Crossref when a DOI resolves, else parsed from the document head |
| `year` | publication year (from Crossref) |
| `metadata_source` | `crossref` \| `document` — origin of title/authors |
| `doi` | resolved DOI |
| `doi_source` | `document` \| `firecrawl` \| `crossref` |
| `citation` | formatted reference string |
| `citation_source` | `crossref` |
| `source_url` | landing page used for the v2 scrape |
| `v2_scraped` | path of the re-scraped markdown, if any |
| `status` | `ok` \| `not-found` \| `no-title` \| `error:...` |
| `notes` | per-file warnings |

Outputs live under `corpus/`, which is gitignored.
