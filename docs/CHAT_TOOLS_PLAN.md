# Chat and Tools Plan — `lucid-rag-app`

- **Written:** 2026-11-29
- **Status:** All 7 steps done 2026-11-29. Steps 1–3 were checked in the running app; steps 4–6 await the manual check below. Not committed. This is the build spec for Phase 2 of `INTERFACE_PLAN.md`.
  - Step 1: dependency, `CHAT_*` config, `chat_tools.py` with `get_gene_expression` and `get_hypothesis`, `test_chat_tools.py`.
  - Step 2: `chat.py` and `test_chat_agent.py`. **Decision A is settled on the adapter**: run live against Qwen, it streamed reasoning, tool input, tool output and text in order, so the fallback is not needed. `chat.py` subclasses the adapter's event stream to turn a hit request limit into a plain closing message, replace other errors with a short message (full error logged), drop Qwen's leading blank lines server-side, and log one line per turn. Tools time out after 30 s via the Agent's `tool_timeout`. The browser must use the AI SDK v7 stream (`sdk_version=7`).
  - The live check used `scripts/chat_model_probe/live_chat.py`, which mounts the router in a TestClient, instead of `curl` against a running app.
  - Live testing found that the model lowercases codes, so `get_hypothesis("h1c")` returned the mechanistic hypothesis. Ids h1a–h3c are both mechanistic ids and proposal codes. A bare code now returns the proposal hypothesis and names the other in `also_matches`; `mechanistic=true` fetches the mechanistic one.
  - Step 3: `/chat` (`pages/ChatPage.tsx`), with `components/chat/views.tsx` (`gene`, `hypothesis`) and `components/chat/viewRef.ts`. `ai` moved to 7.0.185 so `@ai-sdk/react` 4.0.190, which pins that exact `ai`, shares one copy. The gene view shows one study at a time with study pills, not every chart at once. The nav, the home prompt and "Ask about this" still go to `/rag` until step 6. `test_chat_agent.py` also checks that a second turn with tool parts in the history round-trips.
  - Step 4, `search_literature`: passage numbers carry on across searches in one conversation (read from earlier tool results in the history), so [n] is unique in a chat. The browser draws a compact numbered list instead of `ResultCard`s, and `[n]` in the answer opens that passage. RAGStack metadata is sometimes wrong (seen 2026-11-29: a chunk titled "Voltage References" with a baseball-reference.com URL); that is the corpus's reference resolution, not this tool.
  - Step 4, `get_pathway_scores`: a Reactome or GO name given without its id ("DNA Repair") resolves when exactly one stored term matches with the id removed; otherwise `suggestions` are substring matches, then close spellings. Live testing showed Qwen putting [n] on data results, so prompt rule 2 now reserves bracketed numbers for literature passages.
  - Step 4, single cell: both tools return `note` (the provisional caveat) and `design` (every row is CDKN1A KO vs WT at the same dose, 0/0.003/0.03/0.3 Gy; no dose response is measured). Live testing showed Qwen answering "no dose response" instead of "not measured", and quoting tool fields verbatim, so instructions live only in docstrings and the system prompt, tool fields stay factual, and rule 7 says to pass notes on in the model's own words. The single-cell pathway argument is `pathway_name` (`pathway` would shadow the module).
  - Step 4, `get_mutations`: genotype is reported for experiment 4 only (the site's filename-derived genotype is wrong for experiments 1–3); contaminated and missing libraries go in `excluded`. Live testing found (a) Qwen sends `""` for an omitted optional argument, so `experiment` accepts `""`/`"all"` as none and the agent now allows 2 retries; (b) Qwen invented mGy/h rates, so rule 4 forbids any rate no tool returned; (c) Qwen attributed rises over weeks to radiation, so the design note and docstring say to compare doses at the same week.
  - Step 4, `list_hypotheses`: `type` also takes `"mechanistic"`. Under `"all"`, mechanistic hypotheses are id and label only, proposal hypotheses carry their aim but not rivals, and blurbs are cut to 120 characters, to stay under the size cap.
  - Step 4, experiments: `registry.ts` is split into `registry-data.ts` (data) and `registry.ts` (re-exports plus post loading); `lib/doseRates.ts` now exports `RATES` and `EXP3_TO_CAMPAIGN`. `scripts/build_experiments.mjs` writes `frontend/public/experiments.json` (experiments, group labels, dose-rate tables); `build_hypotheses.py` reads hypothesis ids from it, so run `build_experiments.mjs` first. `lucid_rag/tests/test_builds.py` runs both `--check`s. `get_experiment` takes `start` and returns `next_start`, because the cell-states post (21 kB) is over 6,000 characters; the Recovery Analysis 2 caveat is a tool note (`EXPERIMENT_NOTES`), not post text. Live testing found Qwen inventing a `status` argument for the no-argument `list_experiments`, so it is now an optional filter that accepts `""`.
  - Step 5: `GeneExplorerPage` reads `?gene=` or `?pathway=&library=`, `SingleCellPage` reads `?gene=` or `?pathway=&collection=` (plus `source=abc`), on load and whenever the URL changes, and both write the current search back with `replace`. A `lastUrlSearch` ref stops a URL write from starting a second load. The gene, pathway, single-cell and mutation chat views have an "Open in …" link; the hypothesis and experiment cards were already links.
  - Step 6: `/rag` redirects to `/chat` keeping `?q=`; the nav, the home prompt and "Ask about this" go to `/chat`. Deleted `RagPage.tsx`, `ResultCard.tsx` and `HighlightedText.tsx` (no other importers), and from `lib/api.ts` everything but the `Source` type, which the sources view uses. `fetchStats` went too: the chat page shows no passage count. README, QUICKSTART, `start.sh` and a `main.py` comment now name `/chat`. Nothing in the browser calls the `/llm-api` proxy any more; it is left in place.
  - Step 7: `AUTH_PLAN.md` lists `/api/chat` and `chat_router`; `MACHINE_MIGRATION.md` lists mango:8004, RAGStack and the Node build step; `INTERFACE_PLAN.md` status updated. `.env.example` got the `CHAT_*` variables in step 1.
  - Experiment 3 dose units, settled: `doseRates.ts` maps the numeric labels onto dA–dE and each label is that code's predicted rate in mGy/h, so the DNA Mutations page is right and the expression database's dataset description ("numeric Gy doses", from `scripts/build_expression_db.py`) is wrong. `get_gene_expression` adds a study note saying so; the description itself is unchanged until the database is rebuilt.
  - `get_gene_expression` also gives each study a `comparison` (the dataset's description, so KO vs WT is not read as dose vs control) and a `note` for `rpe1_recovery1` (S1–S8 are sessions, not weeks; dF–dJ compared against the other campaign's control).
  - `get_hypothesis` reads `experiments.json` only if it exists. Until step 4 builds it, curated experiments come back empty, which matches today's registry: no post lists `hypotheses` yet.
- **Scope:** `lucid-rag-app` only.
- **Read first:** `docs/INTERFACE_PLAN.md` (Phase 2 and its Model tests section), then `AUTH_PLAN.md`. `AUTH_PLAN.md`, `EXPERIMENTS_PLAN.md` and `MACHINE_MIGRATION.md` are outside this repo, in the `WebApp/` folder that contains it.

## Do not start or restart the app

The person using the session starts and restarts the app. A code edit, a dependency install or a data rebuild is not a reason to launch uvicorn, Vite or `start.sh`. Do not run `npm run build` into `frontend/dist` either, because the running app serves it. Build into a scratch directory to check that the build works.

## Decisions

| # | Decision | Chosen |
|---|---|---|
| A | Stream format | The **Vercel AI UI message stream**: pydantic-ai's `VercelAIAdapter` on the server and `useChat` from `@ai-sdk/react` in the browser. Fallback: a small custom SSE format built on `agent.run_stream_events`, already tested. |
| B | Tool results in the browser | Each tool returns a compact result for the model plus a **view reference**. The chat page uses the reference to fetch full data from the existing REST route and draws it with the existing chart component. Full tables are not sent in the stream. |
| C | Experiment registry on the server | A build script writes `frontend/public/experiments.json` from the TypeScript registry, the same way `build_hypotheses.py` writes `hypotheses.json`. |
| D | Single-cell caveat | Tool descriptions and the system prompt say the single-cell database has an unverified check from the 2026-10-22 rebuild. Chat must not present single-cell results more confidently than the Single Cell page does. |
| E | Model thinking | Shown as a collapsed "Thinking" block under each answer. |
| F | Explorer links | Gene Explorer and Single Cell accept URL parameters (`?gene=`, `?pathway=&library=`), so "Open in…" lands on the right view. |

E and F were the open decisions in `INTERFACE_PLAN.md` Phase 2. They were settled on 2026-11-29 together with A–D.

## Architecture

```
Browser  /chat  (useChat)
  │  POST /api/chat   whole conversation as UI messages
  ▼
FastAPI  lucid_rag/app/chat.py
  │  VercelAIAdapter ── pydantic-ai Agent (system prompt, tools, limits)
  │                        ⇅ OpenAI-compatible
  │                     Qwen3.6-35B-A3B @ mango:8004
  │                        ⇅ tool calls, run in-process
  │  lucid_rag/app/chat_tools.py
  │     ├─ expression.py / pathway.py / scrna.py / mutations.py handler functions
  │     ├─ RAGStack  POST {ragstack_base_url}/v1/retrieve  (server-side key)
  │     └─ frontend/public/hypotheses.json, experiments.json, experiment posts (.md)
  ▼
UI message stream: reasoning · text · tool-input · tool-output · finish
  ▼
Browser: markdown text, collapsed reasoning, tool outputs drawn by a view registry
```

- **The agent loop runs on the server.** The browser sends only the conversation. It no longer builds prompts or calls `/llm-api`.
- **The server stores no conversations.** The browser holds the history and sends it with every request, which is `useChat`'s default. Saved conversations wait for auth (Phase 4).
- **No MCP server.** The tools run in-process with one agent. Tool functions stay plain and typed, so an MCP wrapper (for example FastMCP) can be added later if other clients need them. RAGStack's own MCP server is not used by the app.

## Backend

### Dependencies and config

- `uv add "pydantic-ai-slim[openai]"`. It was tested at 2.77.0; pin a lower bound at that version.
- Add to `config.py` and `.env.example`:
  - `chat_base_url`, default `http://mango.cels.anl.gov:8004/v1`
  - `chat_model`, default `Qwen3.6-35B-A3B`
  - `chat_api_key`, default empty, since vLLM needs none
  - `chat_max_tokens`, default 6000
  - `chat_request_limit`, default 8 model requests per user turn
- Keep these separate from `llm_*` (highlighting) and `llm_gateway_url` (the `/llm-api` proxy).
- `agent.py` (highlighting) imports pydantic-ai but is not wired into any route. Leave it alone; installing pydantic-ai does not change that.

### `lucid_rag/app/chat.py`

- `POST /api/chat`. It hands the request to `VercelAIAdapter` with the agent and returns the streaming response.
- **Check the adapter's API in the installed version first** (`pydantic_ai.ui.vercel_ai`). Test that its event stream carries reasoning, tool input and tool output parts. If it can't, use the fallback from decision A and record why.
- Agent settings:
  - `ModelSettings(max_tokens=chat_max_tokens, temperature=0.6)`
  - `UsageLimits(request_limit=chat_request_limit)`
  - A timeout on every tool. If a limit is hit, end the answer with a plain message rather than an error page.
- Strip the leading `"\n\n"` that Qwen puts before final text if it shows in the UI. Strip it client-side if the adapter gives no hook.
- Register the router in `main.py` before the proxy router, as the other `/api` routers are.
- Log one line per turn: tools called, model requests, tokens and wall time. Do not log message content.

### System prompt

Kept in `chat.py` as one constant. It must say:
1. The assistant answers questions about the LUCID low-dose radiation program: its literature, hypotheses, experiments and data.
2. Use tools for any fact a tool can return. Never invent values, gene results, citations or hypothesis ids.
3. Cite literature by the bracketed passage numbers that `search_literature` returns, for example [2].
4. Never say a hypothesis is supported or refuted on its own judgement. It can report data and the evidence links curated on the site, and say what a result would mean under a hypothesis's decisive test.
5. Dose codes (dA–dJ, d0) are dose rates. Report them with the rate in mGy/h from `list_experiments`, for example "dD (1 mGy/h predicted, 1.47 measured)".
6. The single-cell caveat (decision D).
7. Draft and stub experiment posts are work in progress; say so when citing one.
8. Be concise. Prefer a short answer plus the chart over restating a table.

## Tools

### Conventions for every tool

- **One module:** `lucid_rag/app/chat_tools.py`. Each tool is an `async def` with type hints and a docstring. The docstring is the description the model sees, so write it for the model: what the tool returns, when to use it, valid argument values.
- **Return shape:** a pydantic model with:
  - the compact fields for the model (the tables below);
  - `view`: the render reference for the browser, or `null`;
  - `note`: optional, for caveats the model should repeat.
- **Errors:** catch `HTTPException` from the wrapped handler and return `{"error": "<detail>", "suggestions": [...]}` instead of raising. The model recovered from this shape in the model tests. For an unknown gene, fill `suggestions` from the existing prefix search.
- **Calling route handlers directly:** handlers that take FastAPI `Query(...)` parameters must get every such argument explicitly. Otherwise the default is a `Query` object, not its value. Examples: `pathway.get_pathway_all_studies(term, library=...)`, `expression.search_genes(q=..., limit=...)`, `scrna.get_pathway(pathway, collection=..., source=...)`.
- **Size caps:** each compact result stays under about 2,000 tokens. Cap lists (for example at most 15 significant rows) and add a `truncated` count. A 29k-token table was read correctly in testing, so this is for speed, not correctness.
- **Significance:** padj or FDR below 0.05, the same threshold the charts use.

### Tool list

| Tool | Arguments | Wraps | Model gets | `view` |
|---|---|---|---|---|
| `search_literature` | `query: str`, `top_k: int = 8` (1–15) | RAGStack `POST /v1/retrieve` with `{query, top_k}`, from the server with `X-API-Key` | Numbered passages: `n`, citation (or title, authors, year), DOI, passage text cut to about 600 characters | `{kind: "sources", sources: [...]}`, the full `Source` objects, so the UI can render `ResultCard`s. This is the one tool whose full payload goes in the stream, because there is no REST route to re-fetch. |
| `get_gene_expression` | `gene: str` | `expression.get_gene_all_studies(gene)` | For each study: name, cell type, dataset id, doses and weeks covered, number of significant rows, the largest change (log2FC, dose, week, padj), and up to 15 significant rows | `{kind: "gene", gene, datasets: [...]}` |
| `get_pathway_scores` | `term: str`, `library: "hallmark" \| "reactome" \| "go_bp"` | `pathway.get_pathway_all_studies(term, library=<mapped>)`. Map the short names to `MSigDB_Hallmark_2020`, `Reactome_2022`, `GO_Biological_Process_2023`. On "not found", search with `pathway.search_pathways` and return the top matches as `suggestions`. | For each study: the strongest NES (dose, week, FDR), the number of significant cells, and up to 15 significant rows | `{kind: "pathway", term, library, datasets: [...]}` |
| `get_scrna_gene` | `gene: str` | `scrna.get_gene(gene)` | Rows with phase, dose, avg_log2fc, pct_ko, pct_wt and p_val_adj (significant ones first, capped), the `absent` contrasts, and `note` = the single-cell caveat | `{kind: "scrna_gene", gene}` |
| `get_scrna_pathway` | `pathway: str`, `collection: "hallmark" \| "reactome" \| "go_bp" = "hallmark"` | `scrna.get_pathway(pathway, collection=..., source="contrast")`, resolved through `scrna.search_pathways` when the name is not exact | Label, then rows with dose, phase, NES and padj, plus the caveat in `note` | `{kind: "scrna_pathway", pathway, collection}` |
| `get_mutations` | `experiment: int \| None` (1–4) | `mutations.load_response()` | SNP, indel and large-indel counts summarised per experiment, dose and week (mean and n). Contaminated libraries are counted separately. Missing libraries are listed with their reasons. | `{kind: "mutations", experiment}` |
| `list_hypotheses` | `type: "aim" \| "phyp" \| "orq" \| "all" = "all"` | `frontend/public/hypotheses.json` | Id, label, blurb, and for each proposal hypothesis its Aim and rivals. Granular hypotheses are not listed. | `null` |
| `get_hypothesis` | `id: str` | `hypotheses.json`, plus curated evidence from `experiments.json` (`hypotheses` field) and `hypothesis-pins.json` | Label, blurb, decisive test, pruning rule, neighbours grouped as on the node page (granular ones as a count plus the 5 highest-confidence), and curated evidence. Accept `H1b` as well as `h1b-p` and `P5` as well as `p5`. | `{kind: "hypothesis", id}` |
| `list_experiments` | none | `frontend/public/experiments.json` | Slug, title, status, cell line, design, doses (with rates), timepoints, assays, dataset ids and linked hypotheses | `null` |
| `get_experiment` | `slug: str`, `page: str \| None` | `experiments.json` plus the post Markdown from `frontend/src/experiments/posts/<slug>.md` (or `<slug>/<page>.md`), read from disk | Metadata, status, and the post body with slot directives (`:::chart{…}` and similar) removed, cut to about 6,000 characters | `{kind: "experiment", slug, page}` |
| `find_data_files` (added 2026-12-17) | `experiment`, `assay`, `file_type`, `dose`, `week`, `genotype`, `query`; at least one | The Globus file index (`_lucid_index/_search.jsonl` and `catalog.json`), fetched and cached for an hour by `lucid_rag/app/datafiles.py` | Match count, doses and weeks, the first 15 files (name, type, size), and notes. Never a path or URL. With no match, `total: 0` and what that experiment does have. | `{kind: "files", items: [...], total, folder, indexed_at}`, up to 50 paths; `FilesView.tsx` builds the links |

`find_data_files` notes: the slug-to-folder map (`SLUG_FOLDERS`) is kept by hand, and a test fails if a slug in `experiments.json` is missing from it. The index is rebuilt by hand on Polaris (`./run_lucid_index.sh index`); until then new files are not found, and the tool drops links that answer 404. **Open before prod:** whether chat should link to raw and unpublished data. The files are already readable by anyone with the URL, but chat makes them much easier to find.

`get_experiment` is added to the list in `INTERFACE_PLAN.md`. Without it, chat cannot answer what a write-up found. Cell Painting and document-library tools stay in Phase 4.

### `experiments.json` (decision C)

- `registry.ts` mixes data with Vite-only code (`import.meta.glob`). Split it:
  - `registry-data.ts`: types, `GROUP_LABELS`, `GROUP_ORDER`, `EXPERIMENTS`. No Vite APIs.
  - `registry.ts`: re-exports everything and keeps the post loading. Existing imports do not change.
- `scripts/build_experiments.mjs`:
  - bundles `registry-data.ts` and `frontend/src/lib/doseRates.ts` with rolldown (already in `node_modules` through Vite 8);
  - writes `frontend/public/experiments.json` with the experiments and a `doseRates` map (code → predicted and measured mGy/h);
  - is run with `node scripts/build_experiments.mjs` from the repo root.
- `scripts/build_hypotheses.py` should then read hypothesis ids from `experiments.json` instead of regex-parsing `registry.ts`.
- Both builds get a `--check` mode, and both outputs are committed.

## Frontend

### Page and stream

- `npm install @ai-sdk/react` in `frontend/`, choosing the release that pairs with the installed `ai` v7 (the two packages do not share major version numbers; check the peer dependency).
- New `pages/ChatPage.tsx` at `/chat`, using `useChat` against `/api/chat`.
  - Reuse `ai-elements/prompt-input.tsx` for the input.
  - Clicking a suggested prompt sends it. Show 4 suggestions on an empty chat, such as "What is the decisive test for H1c?" and "How does CDKN1A respond to dose in RPE1?".
  - Accept `?q=` and send it on load. `HypothesisDetailPage`'s "Ask about this" and the home prompt switch from `/rag?q=` to `/chat?q=`.
- **Message parts:**
  - text → markdown, with `react-markdown` and `remark-gfm` (already installed);
  - reasoning → a collapsed "Thinking" block (decision E);
  - tool input → a one-line status chip such as "Looking up CDKN1A expression…";
  - tool output → the view registry below;
  - errors → an inline message with a retry button.
- `/rag` redirects to `/chat`, keeping `?q=`. The nav "Chat" item points to `/chat`. Delete `RagPage.tsx`, along with `retrieveSources`, `generateAnswerStream`, `buildRagMessages` and the hard-coded model name in `lib/api.ts`, once nothing imports them. Keep `fetchStats` if the chat page shows the passage count.

### View registry

`components/chat/views.tsx` maps `view.kind` to a component. Each component fetches its own data through the existing `lib/api.ts` functions and shows a spinner while it loads.

| `kind` | Renders | "Open in…" link |
|---|---|---|
| `gene` | `ExpressionChart` for each dataset in `view.datasets` (reuse `PinnedChart`'s fetch-and-filter logic) | `/expression?gene=…` |
| `pathway` | `PathwayChart` for each dataset | `/expression?pathway=…&library=…` |
| `scrna_gene` | `ScrnaGeneChart` (in `ScrnaCharts.tsx`) | `/single-cell?gene=…` |
| `scrna_pathway` | `ScrnaPathwayDoseChart` | `/single-cell?pathway=…&collection=…` |
| `mutations` | `MutationChart` | `/mutations` |
| `hypothesis` | a small card (label, blurb, decisive test) | `/hypotheses/:id` |
| `experiment` | a card (title, status, summary) | `/experiments/:slug` |
| `sources` | the `ResultCard` list under the answer | each card's DOI link |

An unknown `kind` renders nothing and logs a console warning.

### Explorer URL parameters (decision F)

- `GeneExplorerPage`: on load, read `gene`, or `pathway` with `library`, and run the same search a user would. Keep the URL in sync with the current search through `useSearchParams` and `replace`.
- `SingleCellPage`: the same with `gene`, or `pathway` with `collection`.

## Tests

### Backend (pytest, in `lucid_rag/tests/`)

- `test_chat_tools.py`:
  - every tool against the real SQLite databases where they exist; skip with a reason when a database is missing, as `test_cellpainting.py` does;
  - unknown gene, pathway, hypothesis id and slug return `error` with `suggestions` and do not raise;
  - `H1b` resolves to `h1b-p`;
  - compact results stay under the size cap for a gene with many significant rows;
  - `get_pathway_scores` passes `library` explicitly (this guards the `Query` default trap).
- `test_chat_agent.py`, with no network:
  - pydantic-ai's `TestModel` or `FunctionModel` checks that the agent registers all 10 tools with valid schemas;
  - a `FunctionModel` script that calls a tool, then answers, streams through `/api/chat` with reasoning, tool-input, tool-output and text parts in that order;
  - `request_limit` stops a model that calls tools forever.
- `scripts/build_experiments.mjs --check` and `scripts/build_hypotheses.py --check` pass.

### Live model check

- The 2026-11-29 probe scripts are in `scripts/chat_model_probe/` (raw, stress and pydantic-ai tests against stub tools; see its README).
- Run it by hand when the model or vLLM on mango changes. It is not part of pytest.

### Frontend

- `npx tsc -b` and `npx oxlint src` are clean.
- Build into a scratch `--outDir` to check that the bundle builds.
- Manual check in the running app once the user restarts it:
  - one question per view kind;
  - a follow-up that needs earlier context;
  - a misspelt gene;
  - "Ask about this" from a hypothesis page;
  - each "Open in…" link.

## Order of work

1. Add the dependency and the config fields. Write `chat_tools.py` with `get_gene_expression` and `get_hypothesis` only, plus their tests.
2. Write `chat.py` with the adapter, and check the stream parts with a `FunctionModel` test, then once live with `curl`. **Settle decision A here:** if the adapter falls short, switch to the fallback before building the frontend.
3. Build the chat page with the text, reasoning and tool-chip parts, and the `gene` and `hypothesis` views.
4. Add the remaining tools and views. Split the registry and add `build_experiments.mjs` before `list_experiments` and `get_experiment`.
5. Add the explorer URL parameters and the "Open in…" links.
6. Retire `/rag`: redirect it, update the nav, the home prompt and "Ask about this", and remove the dead code in `lib/api.ts`.
7. Housekeeping (below), then update `INTERFACE_PLAN.md`'s status.

## Housekeeping

- `AUTH_PLAN.md`: add `/api/chat` to the protected routes. It reads unpublished data, the same as the existing data routes.
- `MACHINE_MIGRATION.md`: add the dependency on port 8004 on mango.
- `.env.example`: add the `CHAT_*` variables.

## Risks

- **Overclaiming.** The model may state a hypothesis is supported despite prompt rule 4. Check answers about hypotheses by hand during the manual check, and tighten the prompt if needed.
- **Recovery Analysis 2** (`Study_RPE1_Recovery/Analysis2`) has open concerns: the C2 DE baseline, and d0_hrad R1/R2 dropped by a sample-id bug. Until it is re-analysed, `get_experiment` should add a `note` saying so for any post drawing on it. That is `rpe1-recovery`, and `recovery-vs-irradiation` once it is written. Alternatively, the post can carry the caveat in its own text.
- **Untested model behaviour:** long conversations, tools that return nothing useful, and prompts that try to steer the model off task. Watch for these during the manual check.
- **Latency.** A turn with two tool calls took about 2–3 s alone and up to about 6 s with 6 users at once.

## Out of scope

Cell Painting and document-library tools, opening chat seeded from a hypothesis, saved conversations, and the MCP wrapper. All of these are in Phase 4 of `INTERFACE_PLAN.md`.

## Future improvements

- **Searchable hypotheses (noted 2026-11-29, not scheduled).** Chat can only list hypotheses (`list_hypotheses`) or fetch one by id (`get_hypothesis`), so the model must pick the relevant node from a list by reading it. In live testing, "Which hypothesis is about cell-to-cell heterogeneity?" got P5 and Aim 1 but missed H1b ("Overdispersion / pre-existing heterogeneity"), which was in the list. The site's `HypothesisSearch` box only matches a substring of id, label, blurb and rationale. Options, roughly in order of effort:
  - a `search_hypotheses(query)` tool with keyword scoring (for example BM25) over label, blurb, detail and, for granular hypotheses, rationale, ranked and capped;
  - semantic search: embed each node once at `build_hypotheses.py` time and rank by similarity to the query, either with an embeddings endpoint or by loading the nodes into a RAGStack tenant;
  - the same search behind the site's search box, so the page and chat agree.
  Granular hypotheses (94) gain the most, since `list_hypotheses` only counts them.
