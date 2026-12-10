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

- **Backend** — FastAPI + uvicorn. Calls RAGStack and the chat model server-side (the browser
  never reaches them). Serves static HTML documents. Optional login: see `AUTH_MODE` in `.env.example`.
- **Frontend** — Vite + React + TypeScript + React Router + Tailwind + shadcn/ui + ai-elements.
- **Data** — the literature index lives in RAGStack, not in this repo. Static documents
  from `../lucid_documents/`.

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
- `/chat` - Chat with the LUCID assistant: literature, hypotheses, experiments and data (`/rag` redirects here)

### Stop All Services

```bash
./stop.sh
```

Or press `Ctrl+C` if running `start.sh` in the foreground.

## Prerequisites

- Python 3.11+ with [uv](https://docs.astral.sh/uv/) (recommended) or pip
- Node.js 20+ / npm
- Access to RAGStack and the LLM gateway (see `.env.example`)

## Setup

1. **Env.** Copy the example and fill in the gateway settings:

   ```bash
   cp .env.example .env
   # set RAGSTACK_BASE_URL / RAGSTACK_API_KEY
   ```

2. **Backend deps.**

   ```bash
   uv sync --group web        # add --group dev for pytest
   ```

3. **Frontend deps.**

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
- Chat at `/chat` - try *"How does CDKN1A respond to dose in RPE1?"*

## Tests

```bash
uv run pytest lucid_rag/tests        # no gateway needed
cd frontend && npm run build         # typecheck + production build
```

## Layout

```
lucid_rag/app/
  config.py              settings (pydantic-settings, reads .env)
  agent.py               pydantic-ai highlighting agent (verbatim-span grounding guard)
  main.py                FastAPI: /api/health + /api/search (SSE) + /api/documents + static files
  documents_catalog.json document metadata for browser
frontend/src/
  lib/api.ts                    API clients (data explorers + Documents)
  pages/
    LandingPage.tsx             LDKB landing page with navigation
    DocumentsPage.tsx           Document browser with tabs
    ChatPage.tsx                Chat with the LUCID assistant (/api/chat)
  components/
    DocumentCard.tsx            Document list item
    DocumentViewer.tsx          Modal HTML document viewer
    chat/views.tsx              Charts and cards for chat tool results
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

- **Grounding.** The agent returns only verbatim substrings of the retrieved chunk;
  the server verifies each is an exact substring before turning it into highlight
  offsets, so hallucinated spans are dropped.
- **Errors & logging.** Nothing is swallowed. Upstream failures propagate to
  an HTTP 500 with a `{"detail": "..."}` message (logged with a full traceback);
  highlighting failures mid-stream are logged and surfaced to the client as an SSE
  `error` event. Set `LOG_LEVEL=DEBUG` in `.env` for per-request / per-chunk detail.
  Connection retries are handled by httpx's transport, not a hand-rolled loop.
- **DOI links** prefer the resolver's `source_url`, falling back to
  `https://doi.org/<doi>`.
- Vendored `frontend/src/components/{ui,ai-elements}` are excluded from typechecking via
  `frontend/tsconfig.vendor.json` (a `noCheck` project reference), so generated-code
  version drift doesn't block builds while our own code stays type-checked.
```
