# Chart Interaction Plan — `lucid-rag-app`

- **Written:** 2026-12-10
- **Status:** Planned. Nothing in this document is built.
- **Scope:** the charts and figures the chat shows (`/chat`), and the places they hand off to: the data explorers and the hypothesis pages.
- **Related plans:** `INTERFACE_PLAN.md` (the phases this continues) and `CHAT_TOOLS_PLAN.md` (the tools and the view registry), next to this file.
- **Builds on:** branch `feat/chat-tool-links` (2026-12-10), which added "Ask about this" on the data pages, `?study=` on Gene Explorer, hypothesis-code links in answers, and a conversation kept in session storage.

## Goals

1. A reader can act on what a chart shows without retyping it: click a bar, ask about it.
2. An answer and its chart refer to the same thing: the chart opens on, and marks, what the text describes.
3. The model knows what the reader is looking at when they ask a follow-up.
4. A chart worth keeping can be attached to a hypothesis as evidence, from the chat.
5. Two series can be compared on one chart instead of two cards.

## Do not start or restart the app

The person using the session starts and restarts the app. A code edit is not a reason to launch uvicorn, Vite or `start.sh`.

## Where the chat's charts stand

| Area | Today | Files |
|---|---|---|
| How a chart gets into chat | A tool returns a compact result for the model plus a `view` reference. The page fetches the data again over REST and draws the same chart component the explorer uses. The model never sees the `view` (`strip_views`). | `lucid_rag/app/chat_tools.py`, `lucid_rag/app/chat.py`, `frontend/src/components/chat/views.tsx`, `frontend/src/components/chat/viewRef.ts` |
| Views | `gene`, `pathway`, `scrna_gene`, `scrna_pathway`, `mutations`, `hypothesis`, `experiment`, `sources`. | `viewRef.ts` |
| Interaction inside a chart | Hover tooltip; a study picker (bulk gene and pathway); a significance checkbox (bulk gene). Nothing is clickable. | `ExpressionChart.tsx`, `PathwayChart.tsx`, `ScrnaCharts.tsx`, `MutationChart.tsx` |
| Chart to explorer | "Open in Gene Explorer" carries the gene or pathway and the study shown (`?study=`). Single Cell carries the gene or pathway. Mutations carries nothing. | `views.tsx`, `GeneExplorerPage.tsx` |
| Explorer to chat | "Ask about this" on Gene Explorer, Single Cell and DNA Mutations sends a fixed question about the whole page. | `components/chat/AskAboutLink.tsx` |
| What the model knows about the chart | Only what its own tool returned. It does not know which study the reader picked afterwards. | `ChatPage.tsx` |
| What the chart knows about the answer | Nothing. `get_gene_expression` already returns `largest_change` (dose, week, log2FC, padj) for each study, but the chart does not use it. | `chat_tools.py` (`StudyExpressionSummary`) |
| Evidence pins | `hypothesis-pins.json` is an empty list. Hypothesis pages can already draw a pinned gene or pathway chart (`PinnedChart`), and every hypothesis shows "0 linked evidence". Pins are edited by hand in the repo. | `frontend/src/experiments/hypothesis-pins.json`, `frontend/src/lib/hypotheses.ts` (`ChartPin`), `components/hypotheses/PinnedChart.tsx` |

## Phase A — Click a mark to ask about it

Clicking a bar or point selects it and shows a small "Ask about this" action. The action sends a question that names exactly what was clicked.

- **Selection.** Each chart component takes two optional props: `selected` (the mark to outline) and `onSelect(mark)`. A mark is `{ dose, week }` for bulk charts, `{ dose, phase }` for single-cell charts and `{ experiment, dose, week }` for mutations. Without the props the charts behave as today, so the explorers do not change.
- **The question.** Built in `views.tsx` from the view and the mark, for example: "In RPE1 Experiment 4 — CDKN1A Knockout, what explains CDKN1A at dJ, week 9 (log2FC 1.9, padj < 0.001)?" It is sent in the open conversation with the same `send` the input box uses, so the one-turn-at-a-time guard applies.
- **Dose wording.** The question gives the dose code only. System-prompt rule 4 already makes the model attach the measured rate from `list_experiments`.
- **Keyboard and touch.** Marks are focusable and Enter selects. On touch, the first tap selects and shows the action; there is no hover.

Files: `ExpressionChart.tsx`, `PathwayChart.tsx`, `ScrnaCharts.tsx`, `MutationChart.tsx`, `components/chat/views.tsx`, `ChatPage.tsx` (pass `send` down through `ChatView`).

## Phase B — The answer points at the chart

The chart opens on the study the answer is about and marks the value the text describes.

- **`focus` on the view.** `GeneView` and `PathwayView` gain an optional `focus: { dataset_id, dose, week }`. The tool sets it from data it already has: the study with the largest significant change, and that study's `largest_change`. Single-cell views gain `focus: { dose, phase }` the same way.
- **In the page.** `GeneView` in `views.tsx` starts on `focus.dataset_id` instead of the first study, and passes `focus` to the chart as the initial `selected` mark (Phase A's outline). A one-line caption under the chart says what is marked.
- **Open in the explorer.** The link carries the mark as `?study=&dose=&week=`. Gene Explorer already reads `study`; it also outlines the mark.
- **The model is not involved.** `focus` is computed by the tool, not chosen by the model, so it cannot point at a value that is not in the data. The model still never sees the `view`.

Files: `chat_tools.py` (`GeneView`, `PathwayView`, `ScrnaGeneView`, `ScrnaPathwayView` and the tools that build them), `viewRef.ts`, `views.tsx`, `GeneExplorerPage.tsx`. Tests: `lucid_rag/tests/test_chat_tools.py`.

## Phase C — The model knows what the reader is looking at

When the reader changes a chart and then asks a follow-up, the question arrives with a short description of the charts on screen.

- **What is sent.** For each chart in the last assistant message: its kind, gene or pathway, the study picked, and the selected mark if any. Sent in the request body next to the messages (`body: { charts: [...] }` in the transport's request options), not typed into the question.
- **On the server.** `chat.py` reads `charts` from the body before dispatch, validates it against a small pydantic model (ids only, checked against the registry; at most five charts), and adds it to the run's instructions as one line per chart: "The reader's chart shows CDKN1A, study rpe1_exp4_ko, selected dJ week 9."
- **Limits.** The text is built by the server from validated ids, never copied from the browser, so it cannot carry instructions. The body-size and message-count caps in `chat.py` already cover it.

Files: `ChatPage.tsx`, `views.tsx` (report each chart's state up), `chat.py`. Tests: `lucid_rag/tests/test_chat_agent.py`.

## Phase D — Pin a chart to a hypothesis

A "Pin to hypothesis" action on bulk gene and pathway charts in chat attaches the chart to a hypothesis page as evidence. This is the direct fix for "0 linked evidence".

- **Storage.** Pins move from the JSON file in the repo to a small writable SQLite database on the server, the same pattern as `data/cellpainting_annotations.db`. Columns: `id`, `hypothesis`, `kind`, `gene`, `term`, `library`, `datasets`, `note`, `created_at`. The existing `ChartPin` shape does not change.
- **API.** `GET /api/hypotheses/pins` (public), `POST /api/hypotheses/pins` and `DELETE /api/hypotheses/pins/{id}`. The two writes fall under `AUTH_MODE=writes` with no extra work, because the login already covers every non-GET `/api` request.
- **The dialog.** Pick a hypothesis (search by code or name; preselect one the conversation looked up), and write the one-line note (`ChartPin.note`). The note is required: the site does not infer support, so a pin must say why it is there.
- **Reading pins.** `pinsFor` and `evidenceCount` in `lib/hypotheses.ts` read the API instead of the import. `hypothesis-pins.json` stays as a seed that the server loads when the table is empty.
- **The chat reads the same pins.** `get_hypothesis` already reports curated evidence, today from the JSON file (`PINS_JSON` in `chat_tools.py`). It switches to the table, so a new pin shows up in answers at once.
- **Not in this phase:** pinning single-cell and mutation charts. `PinnedChart` draws only gene and pathway charts today.

Files: new `lucid_rag/app/pins.py`, `config.py` (database path), `main.py` (router), `chat_tools.py` (`get_hypothesis`), `lib/hypotheses.ts`, `views.tsx`, `HypothesisDetailPage.tsx` (remove a pin). Tests: new `lucid_rag/tests/test_pins.py`.

## Phase E — Compare on one chart

One chart with two series, instead of two cards the reader compares by eye.

- **Tool.** `compare_expression(genes, dataset_id)` for two to four genes in one study, and `compare_studies(gene, dataset_ids)` for one gene in two studies (KO against wild type is the common case). Each returns the same compact summaries as `get_gene_expression` and a `compare` view.
- **View.** A new `compare` kind in `viewRef.ts` and `views.tsx`. Series share the x axis (week) and are split by colour for the gene or study and by pattern for dose, with small multiples by dose when more than two doses are shown.
- **Rule for the model.** Use a compare tool when the question names two genes or two arms; otherwise use the single tools.

Files: `chat_tools.py`, `chat.py` (system prompt), `viewRef.ts`, `views.tsx`, new `components/CompareChart.tsx`. Tests: `test_chat_tools.py`.

## Phase F — Small conveniences

- Expand a chart to the page width.
- Download the chart as PNG and its rows as CSV.
- Show the data table under the chart (the explorers' table components, collapsed by default).

Files: `views.tsx` (`Frame` gets the actions), the table components already in `components/`.

## Order of work

1. **A, B and C together.** They share the `selected` mark and the per-chart state, they need no new storage, and together they make charts and chat work in both directions. B and C each need backend tests.
2. **D.** The most valuable for the project. Needs the decisions below first.
3. **F.** Independent; can go in at any point.
4. **E.** The most work: new tools, a new chart, and a prompt rule to tune against the live model.

## Decisions needed before Phase D

1. **Who may pin.** Anyone with the site password (what `AUTH_MODE=writes` gives), or a smaller group. A smaller group needs named accounts, which the site does not have.
2. **Review.** Pins appear at once, or wait for approval. With a shared password there is no record of who pinned what; `created_at` and the note are all there is.
3. **Backups.** The pins database holds curated work that exists nowhere else. It needs to be in whatever backs up `data/cellpainting_annotations.db`.

## Tests

- **Backend (pytest).** `focus` is set from the largest significant change and absent when nothing is significant. The `charts` body is validated, capped and turned into instruction lines; unknown ids are dropped. Pins: create, list, delete, 401 without login under `AUTH_MODE=writes`, seed load from the JSON file.
- **Frontend.** No test runner is set up; check in the running app: click-to-ask on each chart kind, the mark an answer opens on, a follow-up after switching study, a pin appearing on its hypothesis page.
- **Live model check.** After C and E, ask the questions in `scripts/chat_model_probe/` plus: a follow-up that depends on the picked study, and a two-gene question that should use the compare tool.

## Risks

- **Chart components are shared with the explorers.** Every new prop is optional and defaults to today's behaviour.
- **Recharts click targets are small on dense charts.** Mutation panels have narrow bars; select by nearest mark within the hovered column, not by exact hit.
- **Context sent with a question (Phase C) could drift from what is on screen.** Send it at submit time from the charts' current state, never from stored history.
- **Pins are a public statement about the science.** The required note and the "the site does not infer support" wording stay; the chat still may not say a hypothesis is supported (system-prompt rule 3).
- **Session storage holds the conversation**, including each chart's `view`. Selected marks are view state and are not stored; a restored conversation opens each chart on its `focus`.

## Out of scope

- Free-form plotting by the model (code that draws arbitrary figures).
- Editing data or thresholds from a chart.
- Cell Painting images in chat (needs the Phase 4 Cell Painting tools in `INTERFACE_PLAN.md` first).
- Saved conversations on the server.
