# LDKB - LUCID Knowledge Base

A dual-purpose web application providing both a document browser and AI-powered search interface for the LUCID low-dose radiation research corpus.

## Features

- **Landing Page**: Clean entry point with navigation to Documents and RAG sections
- **LUCID Documents**: Browse and view 29 organized documents across 3 categories:
  - Scientific Papers (8 documents)
  - Program Reports (10 documents)
  - Open Problems (11 documents)
- **LUCID RAG**: AI-powered semantic search with answer generation across 13.7k papers

### Architecture

- **Backend** — FastAPI + uvicorn, OpenAI-compatible embeddings, LanceDB vector store,
  pydantic-ai highlighting agent. Streams results over SSE. Serves static HTML documents.
- **Frontend** — Vite + React + TypeScript + React Router + Tailwind + shadcn/ui + ai-elements.
- **Data** — RAG corpus built from `corpus/references.csv` (metadata, `status == ok` rows) joined
  to the full text in `corpus/all_markdown/<hash>.mmd`. Static documents from `../lucid_documents/`.

```
query ─► embed ─► LanceDB ANN ─► group chunks to papers ─► SSE `hit` (card)
                                                          └► highlight agent ─► SSE `highlight` (<mark>)
```

## Quick Start

### Start All Services

```bash
./start.sh
```

This will start both the FastAPI backend (port 8000) and React frontend (port 12001).

**Access the application at:** http://localhost:12001

### Application Routes

- `/` - Landing page with navigation
- `/documents` - Document browser with 3 categories
- `/rag` - AI-powered search interface

### Stop All Services

```bash
./stop.sh
```

Or press `Ctrl+C` if running `start.sh` in the foreground.

## Prerequisites

- Python 3.11+ with [uv](https://docs.astral.sh/uv/) (recommended) or pip
- Node.js 20+ / npm
- An OpenAI-compatible **embeddings** gateway and **LLM** gateway (separate base_url +
  key each — see below for RAG functionality)

## Setup

1. **Env.** Copy the example and fill in the gateway settings:

   ```bash
   cp .env.example .env
   # set EMBEDDINGS_BASE_URL / EMBEDDINGS_API_KEY / EMBEDDINGS_MODEL
   #     LLM_BASE_URL / LLM_API_KEY / LLM_MODEL
   ```

2. **Backend deps.**

   ```bash
   uv sync --group web        # add --group dev for pytest
   ```

3. **Build the vector index** (only rows with `status == ok` are indexed; re-run any
   time to pick up newly-resolved documents — it's incremental):

   ```bash
   uv run python -m lucid_rag.app.ingest --limit 50 --rebuild   # quick test slice
   uv run python -m lucid_rag.app.ingest                        # full corpus
   ```

4. **Frontend deps.**

   ```bash
   cd frontend && npm install
   ```

## Run (development)

**Option 1: Use the start script (recommended)**

```bash
./start.sh    # Starts both backend and frontend
```

**Option 2: Manual start in two terminals**

```bash
# Terminal 1 — API on :8000
uv run uvicorn lucid_rag.app.main:app --reload

# Terminal 2 — UI on :12001 (proxies /api → :8000)
cd frontend && npm run dev
```

Open http://localhost:12001 and navigate to:
- Landing page at `/`
- Documents browser at `/documents`
- RAG search at `/rag` - try *"CK2 phosphorylation of SIRT1 after ionizing radiation"*

## Tests

```bash
uv run pytest lucid_rag/tests        # chunking + retrieval (no gateway needed)
cd frontend && npm run build         # typecheck + production build
```

## Layout

```
lucid_rag/app/
  config.py              settings (pydantic-settings, reads .env)
  chunking.py            .mmd cleanup + token-window chunker
  embeddings.py          OpenAI-compatible embeddings client
  ingest.py              CSV ⋈ .mmd → chunk → embed → LanceDB  (CLI)
  retrieval.py           embed query + LanceDB search + group by paper
  agent.py               pydantic-ai highlighting agent (verbatim-span grounding guard)
  main.py                FastAPI: /api/health + /api/search (SSE) + /api/documents + static files
  documents_catalog.json document metadata for browser
frontend/src/
  lib/api.ts                    API clients (RAG + Documents)
  pages/
    LandingPage.tsx             LDKB landing page with navigation
    DocumentsPage.tsx           Document browser with tabs
    RagPage.tsx                 RAG search interface
  components/
    DocumentCard.tsx            Document list item
    DocumentViewer.tsx          Modal HTML document viewer
    ResultCard.tsx              RAG search result card
    HighlightedText.tsx         Highlighted search snippets
    ai-elements/PromptInput     Search input
    ui/                         shadcn/ui components
  App.tsx                       React Router setup
scripts/               reference resolver (populates references.csv) — see scripts/README.md
start.sh               Start both backend and frontend
stop.sh                Stop all services
```

## API Endpoints

- `GET /api/health` - Health check
- `GET /api/stats` - Corpus statistics
- `POST /api/search` - Streaming RAG search (SSE)
- `GET /api/documents` - Document catalog JSON
- `/static/*` - Static HTML documents

API documentation available at: http://localhost:8000/docs

## Document Organization

### Scientific Papers (83-90)
Research papers on radiation biology, gene expression, and mechanistic responses.

### Program Reports (91-94)
LUCID program status reports, campaign summaries, and deliverables.

### Open Problems (KUKLA + P01-P07)
KUKLA-10 open problems overview and LUCID problem tutorials with one-pagers.

Documents are converted to HTML for in-browser viewing. Original DOCX/PDF files are available for download.

## Config notes

- **Two gateways.** Embeddings and the LLM use separate `*_BASE_URL` / `*_API_KEY`
  (both OpenAI-compatible). Model IDs are env-configurable.
- **Grounding.** The agent returns only verbatim substrings of the retrieved chunk;
  the server verifies each is an exact substring before turning it into highlight
  offsets, so hallucinated spans are dropped.
- **Errors & logging.** Nothing is swallowed. Retrieval/embedding failures propagate to
  an HTTP 500 with a `{"detail": "..."}` message (logged with a full traceback);
  highlighting failures mid-stream are logged and surfaced to the client as an SSE
  `error` event. Set `LOG_LEVEL=DEBUG` in `.env` for per-request / per-chunk detail.
  Connection retries are handled by httpx's transport, not a hand-rolled loop.
- **DOI links** prefer the resolver's `source_url`, falling back to
  `https://doi.org/<doi>`.
- The LanceDB index lives under `corpus/lancedb/` (gitignored).
- Vendored `frontend/src/components/{ui,ai-elements}` are excluded from typechecking via
  `frontend/tsconfig.vendor.json` (a `noCheck` project reference), so generated-code
  version drift doesn't block builds while our own code stays type-checked.
```
