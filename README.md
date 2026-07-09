# Corpus RAG Search

Semantic search over the ~13.7k-paper corpus. A user types a query; the backend
retrieves the most relevant papers and a small LLM "agent" highlights the passage in
each hit that best matches the query. Results render as a card list (title, authors,
DOI link, highlighted snippet).

- **Backend** — FastAPI + uvicorn, OpenAI-compatible embeddings, LanceDB vector store,
  pydantic-ai highlighting agent. Streams results over SSE.
- **Frontend** — Vite + React + Tailwind + shadcn/ui + ai-elements.
- **Data** — built from `corpus/references.csv` (metadata, `status == ok` rows) joined
  to the full text in `corpus/all_markdown/<hash>.mmd`.

```
query ─► embed ─► LanceDB ANN ─► group chunks to papers ─► SSE `hit` (card)
                                                          └► highlight agent ─► SSE `highlight` (<mark>)
```

## Prerequisites

- Python 3.11+ with [uv](https://docs.astral.sh/uv/)
- Node.js 20+ / npm
- An OpenAI-compatible **embeddings** gateway and **LLM** gateway (separate base_url +
  key each — see below)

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

Two terminals:

```bash
# Terminal 1 — API on :8000
uv run uvicorn lucid_rag.app.main:app --reload

# Terminal 2 — UI on :5173 (proxies /api → :8000)
cd frontend && npm run dev
```

Open http://localhost:5173 and search, e.g.
*"CK2 phosphorylation of SIRT1 after ionizing radiation"*.

## Tests

```bash
uv run pytest lucid_rag/tests        # chunking + retrieval (no gateway needed)
cd frontend && npm run build         # typecheck + production build
```

## Layout

```
lucid_rag/app/
  config.py       settings (pydantic-settings, reads .env)
  chunking.py     .mmd cleanup + token-window chunker
  embeddings.py   OpenAI-compatible embeddings client
  ingest.py       CSV ⋈ .mmd → chunk → embed → LanceDB  (CLI)
  retrieval.py    embed query + LanceDB search + group by paper
  agent.py        pydantic-ai highlighting agent (verbatim-span grounding guard)
  main.py         FastAPI: /api/health + /api/search (SSE)
frontend/src/
  lib/api.ts              SSE client
  components/ResultCard, HighlightedText, ai-elements/PromptInput
  App.tsx                 search UI
scripts/            reference resolver (populates references.csv) — see scripts/README.md
```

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
