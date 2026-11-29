# Interface Plan — `lucid-rag-app-dev`

- **Written:** 2026-11-29
- **Status:** Phase 1 done, accepted and committed on 2026-11-29 (evidence links still to curate). Phase 2 model tests passed and its build spec is in `CHAT_TOOLS_PLAN.md`; implementation not started. Phases 3–4 not started.
- **Scope:** `lucid-rag-app-dev` only. `lucid-rag-app` is being replaced and gets no changes.
- **Related plans:** `CHAT_TOOLS_PLAN.md` (the Phase 2 build spec, next to this file), `AUTH_PLAN.md`, `EXPERIMENTS_PLAN.md`, `MACHINE_MIGRATION.md`. `AUTH_PLAN.md`, `EXPERIMENTS_PLAN.md` and `MACHINE_MIGRATION.md` are outside this repo, in the `WebApp/` folder that contains it.

## Goals

1. Move the site toward a chat-first interface, with tool calling over the data the site already serves.
2. Make the hypotheses the center of the site, with a more engaging way to explore them.
3. Keep the experimental data explorers visible and one click away. Chat is a way into them, not a replacement.
4. Let people browse the raw data files in the Globus collection.

## Do not start or restart the app

The person using the session starts and restarts the app. A code edit or a data rebuild is not a reason to launch uvicorn, Vite or `start.sh`.

## Where the site stands

| Area | Today | Files |
|---|---|---|
| Home | Eight cards of equal weight. No shared navigation; each page has only a Home button. | `frontend/src/pages/LandingPage.tsx`, `frontend/src/App.tsx` |
| RAG | Single shot: retrieve 10 passages, stream one answer. No conversation, no tools. The prompt is built in the browser and sent through the `/llm-api` proxy. | `frontend/src/pages/RagPage.tsx`, `frontend/src/lib/api.ts`, `lucid_rag/app/proxy.py` |
| Hypotheses | Only in the static `/graph` page, outside the React app. Not linked to any experiment or chart. | `graph/index.html`, served by `lucid_rag/app/main.py` |
| Data explorers | Gene Explorer, Single Cell, DNA Mutations, Cell Painting. Each has a JSON API. | `lucid_rag/app/{expression,pathway,scrna,mutations,cellpainting}.py` |
| Experiments | Markdown posts with a metadata registry. Each post lists NFS paths as `sources`. | `frontend/src/experiments/registry.ts` |
| Files | No file browsing. Globus is not referenced anywhere in the code. | — |

Facts the phases below rely on:

- **Hypothesis data** is in `../lucid-open-problems-graph/graph_data.json`, beside this repo: 242 nodes and 370 edges. Node types include `aim` (3), `phyp` (13 proposal hypotheses, H1a–H3d), `hyp` (31 mechanistic), `ghyp` (94 granular) and `orq` (10 open problems). Every node has `id`, `label`, `blurb`, `detail`, `eyebrow`, `tag`, `layer`, `link`.
- **The app's graph copy is the current one.** `graph/index.html` (2026-10-02) differs from `../lucid-open-problems-graph/index.html` (2026-08-11) only in interface code (Home button, favicon, plurals). The embedded data is identical to `graph_data.json`.
- **pydantic-ai is not installed.** `lucid_rag/app/agent.py` imports it, but nothing imports `agent.py`, and pydantic-ai is in neither `pyproject.toml` nor `uv.lock` (checked 2026-11-29). Phase 2 adds `pydantic-ai-slim[openai]`; it was tested at version 2.77.0.
- **Today's answer model** is `RedHatAI/Llama-4-Scout-17B-16E-Instruct-FP8-dynamic`, hardcoded in `frontend/src/lib/api.ts`, on the gateway at `LLM_GATEWAY_URL` (mango, port 8003).
- **The chat model for now** is `Qwen3.6-35B-A3B` at `http://mango.cels.anl.gov:8004/v1` (vLLM, OpenAI-compatible, 131,072-token context, no API key needed). Tested on 2026-11-29:
  - Tool calling works: a request with one function tool came back with `finish_reason: tool_calls` and well-formed arguments.
  - It is a reasoning model. Thinking arrives in a separate `reasoning` field and counts against `max_tokens`. One run with `max_tokens: 300` spent the whole budget thinking and returned no tool call; the same request with 2,000 succeeded using 182 tokens.
- **The Globus collection** is at `https://g-f2ed27.fd635.8443.data.globus.org`. Probed on 2026-11-29 without credentials:
  - Anonymous GET works, so read access is public.
  - Directories return an empty body. Globus documents that HTTPS access does not support directory listings, and there is no setting to enable them.
  - CORS allows any origin and byte ranges are supported, so the browser can fetch files directly.

## Phase 1 — Shared navigation and a hypotheses page

No new infrastructure. This is the first piece of work.

### Navigation

- Add one layout component with a top bar: **Chat, Hypotheses, Experiments, Data, Library**.
  - **Data** is a menu holding Gene Explorer, Single Cell, DNA Mutations and Cell Painting.
  - **Chat** points at `/rag` until Phase 2 replaces it.
- Wrap every route in `App.tsx` with the layout and remove the per-page Home buttons.

### Hypothesis data

- Add a build script in `scripts/` that reads `graph_data.json` and writes a trimmed JSON for the app: aims, proposal hypotheses, mechanistic hypotheses, granular hypotheses, open problems, and the edges between them (`has_hypothesis`, `maps_to`, `classifies`, `operationalizes`, `proposes`).
- Serve it as a static asset or from a small `GET /api/hypotheses` route. A static asset is enough until chat needs to query it.
- Keep `graph_data.json` as the single source. Do not hand-edit the trimmed copy.

### Network design (chosen 2026-11-29, replacing the column board)

The pages show the network, not columns. `/graph` already draws all 242 nodes with d3 force, so these views complement it: a fixed radial overview, and a view of one node and its neighbours (van Ham's "search, show context, expand on demand"). Rendering is d3-force plus React SVG, with transitions from `motion`.

### Hypotheses map — `/hypotheses`

- A radial map: the 3 Aims at the centre, each Aim's rival proposal hypotheses side by side on the middle ring with a shaded "rivals" arc, and the 10 open problems on the outer ring, each placed near the Aims and hypotheses linked to it.
- Granular hypotheses are collapsed into a count badge on their proposal hypothesis. Each open problem carries a badge with its count of mechanistic hypotheses.
- Hovering a node highlights its neighbours and shows its blurb. Clicking a node opens its view.
- A text list of the same content (hypotheses by Aim, then the open problems) sits below the map, for scanning and for screen readers.
- A search box jumps to any node.

### Node view — `/hypotheses/:id`

- Works for every node type (Aims, proposal, mechanistic and granular hypotheses, open problems), which settles decision 2 below.
- The selected node sits in the centre, with its neighbours grouped by relation around it, for example Aim, Rivals, Maps to and Granular for a proposal hypothesis. Rivals are drawn dashed, since they are not edges in the data. A group of more than 36 shows "+N more".
- Clicking a neighbour moves the centre to it, and nodes still on screen glide to their new places.
- The side panel shows the statement and decisive test or pruning rule (from `detail`).
- Linked open problems and mechanistic hypotheses.
- Granular hypotheses classified under it, with their classification rationale.
- **Evidence panel:** linked experiment posts, and pinned live charts (a gene or pathway rendered with the existing `ExpressionChart` and `PathwayChart`).
- An **Ask about this** button. It links to `/rag` with the hypothesis as the query until Phase 2.
- A link to the same node in the graph view.

### Evidence links are curated

- Add an optional `hypotheses: string[]` field to `Experiment` in `registry.ts`, holding hypothesis ids. The detail page reads the reverse mapping.
- Pinned charts are listed by hand in a small file next to the registry: hypothesis id, chart type, gene or pathway, dataset ids.
- The site does not infer or assert support on its own. This matters while the Recovery Analysis questions are open.

### Home

- Top: the chat prompt (submits to `/rag` for now).
- Center: a compact version of the radial map (no hypothesis names; hover shows them).
- Below: one row of data tools and the Experiments and Library links.

### Graph

- Keep `/graph` as the full-network view. It is linked from the map page, and each node view links to `/graph#<id>`.

### Decisions for this phase

1. ~~Which graph copy is current~~: the app's copy (see above).
2. ~~Pages for mechanistic hypotheses~~: every node gets a view.
3. **Open:** which experiments map to which hypotheses. No links have been added yet: `hypotheses` is empty on every registry entry and `hypothesis-pins.json` is `[]`. The two `claim-*` posts are the obvious first entries.

### Tests

- `scripts/build_hypotheses.py` fails if a hypothesis id referenced in `registry.ts` or `hypothesis-pins.json` is missing, if the counts are not 3 Aims and 13 proposal hypotheses, or if a proposal hypothesis has no single Aim. `--check` also fails when `public/hypotheses.json` is stale. Done, and the failure case was checked by hand.
- A node with no evidence shows an empty-evidence note, not an error. Done.
- The frontend has no test runner, so there are no automated render tests. Layouts were checked by rendering the map and five node views to PNG offline.

### What was built

| Piece | File |
|---|---|
| Data build | `scripts/build_hypotheses.py` → `frontend/public/hypotheses.json` (151 nodes, 199 edges; also keeps `stack` and `meta` edges between open problems) |
| Data access | `frontend/src/lib/hypotheses.ts` |
| Top bar | `frontend/src/components/SiteLayout.tsx` (wraps every route; per-page Home links removed) |
| Map, node view, search, pinned chart | `frontend/src/components/hypotheses/` |
| Pages | `frontend/src/pages/HypothesesPage.tsx`, `HypothesisDetailPage.tsx`, new `LandingPage.tsx` |
| Curated evidence | `hypotheses?: string[]` on `Experiment`; `frontend/src/experiments/hypothesis-pins.json` |
| Ask about this | `/rag?q=…`; `RagPage` now runs a `q` query on load |
| Graph deep link | `/graph#<node id>` opens that node (`graph/index.html`) |

Rebuild the data after `graph_data.json` changes: `python scripts/build_hypotheses.py`.

## Phase 2 — Chat with tool calling

Replaces the RAG page.

### Model tests (2026-11-29)

Before building anything, Qwen3.6-35B-A3B on mango:8004 was tested with stub tools (fixed data), `temperature` 0.6 and `max_tokens` 6000. Every test passed.

| Test | Result |
|---|---|
| Single call | 5/5 |
| Two-step chain (tool B needs an argument only tool A returns) | 5/5, one call per turn, about 1.5 s |
| Two independent lookups | 5/5, both calls in one message |
| Streaming with tools | 5/5. Reasoning deltas arrive at about 0.08 s and the tool call by about 0.4 s; arguments are valid JSON and `finish_reason` is `tool_calls` |
| Question that needs no tool | 5/5, answered without a tool call |
| pydantic-ai, chain and parallel, streamed | 3/3 each. Thinking, text, tool calls and tool results arrive as separate event types |
| Routing across the full 9-tool set | 3 runs × 8 prompts, every prompt chose the expected tool |
| One value inside a 400-row table (about 29k prompt tokens) | 3/3 |
| Recovery from "gene not found" | 3/3, retried with the corrected symbol |
| Follow-up turn that needs the earlier context | 3/3 |
| 6 concurrent two-step requests | 2.6 s alone; 6.1 s worst case with 6 at once |

Findings that change the build:
- Thinking was short (about 150–700 tokens), so `max_tokens` around 6000 leaves plenty of room.
- Final text starts with `"\n\n"`, so strip it.
- In pydantic-ai 2.x, `run_stream_events` is an async context manager (`async with … as stream`). Thinking arrives as `ThinkingPart` events.
- Summarising large tables for the model is now about cost and latency rather than correctness, since a 29k-token table was read correctly.

Limits of the tests:
- Stub data, 3–5 runs per test, and cleanly worded prompts.
- Untested: long conversations, how the model behaves when a tool returns nothing useful, and prompts that try to steer it off task.

### Backend

- New `lucid_rag/app/chat.py` with a streaming `POST /api/chat` endpoint. The agent loop runs on the server with pydantic-ai; the browser no longer builds prompts.
- Add `chat_base_url` and `chat_model` to `config.py`, defaulting to `http://mango.cels.anl.gov:8004/v1` and `Qwen3.6-35B-A3B`. Keep them separate from `llm_base_url` and `llm_model`, which the highlighting agent uses.
- The server calls the chat model directly, so `/api/chat` does not go through the `/llm-api` proxy and nothing is added to its allowlist.
- Set a generous `max_tokens` (several thousand) so thinking cannot starve the tool call or the answer. Decide whether to stream the `reasoning` field to the browser as a collapsed "thinking" block or drop it.
- Remove the model name from `frontend/src/lib/api.ts` once `/rag` is retired.
- First tools, each wrapping code that already exists:

| Tool | Wraps |
|---|---|
| `search_literature` | RAGStack `/v1/retrieve` |
| `get_gene_expression` | `expression.py` gene lookup across studies |
| `get_pathway_scores` | `pathway.py` |
| `get_scrna_gene`, `get_scrna_pathway` | `scrna.py` |
| `get_mutations` | `mutations.py` |
| `get_hypothesis`, `list_hypotheses` | Phase 1 hypothesis data |
| `list_experiments` | the experiment registry (needs a server-readable copy) |

- Tools return compact, typed results. Large tables are summarised for the model, and the full payload goes to the browser for rendering.
- The stream carries text tokens, tool-call events and tool results as separate event types.

### Frontend

- New chat page at `/chat`; `/rag` redirects to it.
- **Tool results render as the existing components.** A gene question shows the real `ExpressionChart` inline, with an **Open in Gene Explorer** link carrying the same gene and studies.
- Literature results keep the current `ResultCard` list, as a sources panel under each answer.
- Conversation state lives in the browser for now. Saved conversations wait for auth.

### Decisions for this phase

1. Whether to show the model's thinking in the chat UI.
2. Whether data explorers need to accept URL parameters they do not accept today, so that **Open in…** links land on the right view.

### Risks

- `/api/chat` is one more unauthenticated route that reads unpublished data. Exposure is the same as today's data routes, but it should be added to the protected list in `AUTH_PLAN.md`.
- Multi-step chains, parallel calls and streaming with tools passed on 2026-11-29 (see Model tests). Retest if the model or the vLLM version on mango changes.
- Port 8004 on mango is a new dependency. Add it to `MACHINE_MIGRATION.md` and `.env.example`.
- The single-cell database has an unverified page-text check from the 2026-10-22 rebuild. Chat should not present single-cell results more confidently than the page does.

## Phase 3 — Globus file browser

### Listing

HTTPS access cannot list directories, so the app needs its own index.

- A script walks the collection root and writes **one small listing per directory**, not one large manifest. The browser fetches a listing only when that folder is opened.
- If the collection root is mounted on this machine, the script is a plain filesystem walk. If not, it calls the Globus Transfer API `ls` operation, which needs a registered Globus app.
- The listings can be served by the app, or written into the collection itself and fetched over HTTPS like any other file.
- The index is only as fresh as the last run. Show the crawl date in the browser.

### Image folders

- A folder of microscopy images becomes **one summary entry**: file count, total size, and the filename pattern (for example `{well}_f{field}_ch{channel}.tiff`). Individual image files are not indexed.
- The app builds an image's URL from plate, well, field and channel.
- Image sets are browsed by experiment structure: a plate map, then fields and channels for a well. `NucleusGallery`, `FieldViewer` and the nuclei catalog in `cellpainting.py` are the starting point.
- Raw 16-bit TIFFs do not display in a browser. The viewer shows a server-rendered PNG preview (the Cell Painting backend already has a preview cache) and offers the original as a download.

### Browser page — `/files`

- Folder tree and file table, with search over the listings.
- Inline preview for CSV and TSV (first rows by byte range), PNG and JPEG, HTML and PDF.
- Download links point straight at the Globus URL.
- Each experiment's `sources` paths become links into the browser. This needs a mapping from NFS path to collection path.

### Chat tools

- `list_files` and `search_files` over the listings and image-set summaries.
- `preview_file` for small tables.

### Decisions for this phase

1. **Which directory the collection root maps to, and whether it is mounted on this machine.**
2. How the image folders are laid out and named.
3. Whether public read access to the collection is intended, given that it holds unpublished data.

## Phase 4 — Deepen

- Remaining chat tools: Cell Painting summaries, document library lookup.
- Hypothesis-aware chat: opening chat from a hypothesis page seeds the conversation with its statement, decisive test and linked evidence.
- A side-by-side view for rival hypotheses: what each predicts, next to the linked data.
- Saved and shareable conversations, once auth exists.

## Order and dependencies

| Phase | Depends on | Blocked by an open decision |
|---|---|---|
| 1. Navigation and hypotheses | Nothing | No (the three decisions can be settled while building) |
| 2. Chat | Phase 1 hypothesis data, for two of the tools | No |
| 3. Globus browser | Nothing; chat file tools need Phase 2 | Collection root path |
| 4. Deepen | Phases 1–3 | — |

Phases 2 and 3 are independent of each other and can be done in either order.

## References

- [HTTPS Access to Collections](https://docs.globus.org/globus-connect-server/v5/https-access-collections/)
- [Transfer API file operations](https://docs.globus.org/api/transfer/file_operations/)
- [`globus ls` CLI reference](https://docs.globus.org/cli/reference/ls)
