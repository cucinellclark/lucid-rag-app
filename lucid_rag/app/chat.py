"""Chat agent: POST /api/chat.

The browser (`useChat` from @ai-sdk/react) sends the whole conversation as UI
messages; pydantic-ai's `VercelAIAdapter` runs the agent loop here and streams
the Vercel AI UI message stream back: reasoning, text, tool input, tool output.
The server stores no conversations.

`_ChatEventStream` adjusts the adapter's stream in three ways:
- a hit request limit ends the answer with a plain message instead of an error;
- other errors are logged in full and shown to the user as a short message;
- the leading blank lines Qwen puts before its final text are dropped.
It also logs one line per turn (tools, model requests, tokens, wall time) and
never logs message content.

With `chat_model_select` on (dev only), the page may name another model in the
`X-Chat-Model` header; GET /api/chat/config tells the page whether to offer it.
"""

from __future__ import annotations

import dataclasses
import json
import logging
import re
import time
from dataclasses import dataclass, field
from functools import lru_cache
from typing import TYPE_CHECKING, Annotated, Any, Literal

import pydantic_ai
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, StringConstraints, ValidationError
from pydantic_ai import Agent
from pydantic_ai.capabilities import ProcessHistory
from pydantic_ai.exceptions import ModelAPIError, UsageLimitExceeded
from pydantic_ai.messages import ModelMessage, ModelRequest, ToolReturnPart
from pydantic_ai.models.openai import OpenAIChatModel
from pydantic_ai.profiles.openai import OpenAIModelProfile
from pydantic_ai.providers.openai import OpenAIProvider
from pydantic_ai.settings import ModelSettings
from pydantic_ai.ui.vercel_ai import VercelAIAdapter, VercelAIEventStream
from pydantic_ai.ui.vercel_ai.response_types import (
    ErrorChunk,
    TextDeltaChunk,
    TextEndChunk,
    TextStartChunk,
)
from pydantic_ai.usage import UsageLimits

from lucid_rag.app import chat_tools
from lucid_rag.app import pathway as pathway_db
from lucid_rag.app import scrna as scrna_db
from lucid_rag.app.config import get_settings
from lucid_rag.app.ratelimit import SlidingWindow, client_key

if TYPE_CHECKING:
    from collections.abc import AsyncIterator

    from pydantic_ai.messages import (
        FunctionToolCallEvent,
        TextPart,
        TextPartDelta,
    )
    from pydantic_ai.models import Model
    from pydantic_ai.run import AgentRunResultEvent
    from pydantic_ai.ui.vercel_ai.response_types import BaseChunk
    from starlette.responses import Response

logger = logging.getLogger(__name__)

# The first-run banner would land in the server log.
pydantic_ai.BANNER_ENABLED = False

router = APIRouter(prefix="/api", tags=["chat"])

SYSTEM_PROMPT = f"""\
You are the assistant for LUCID, a low-dose radiation biology research program. \
You answer questions about its literature, hypotheses, experiments and data.

Rules:
1. Use a tool for any fact a tool can return. Never invent values, gene results, \
citations or hypothesis ids. If a tool returns an error with suggestions, pick the \
intended one or ask the user.
2. Cite literature by the bracketed passage numbers that search_literature returns, \
for example [2]. Brackets with numbers are only for those passages: never put them \
on results from the data tools (expression, pathways, hypotheses); name the study, \
dose and week instead.
3. Never say a hypothesis is supported or refuted on your own judgement. You may \
report data and the evidence curated on the site, and say what a result would mean \
under a hypothesis's decisive test.
4. Dose codes (dA-dJ, d0) are dose rates, not doses. Report them with the rates \
from list_experiments, for example "dD (1 mGy/h predicted, 1.47 measured)"; call it \
if you have not yet in this conversation. Never state a dose rate or dose in mGy/h or \
Gy that no tool returned in this conversation; give the code alone instead.
5. Single-cell data: {chat_tools.SCRNA_CAVEAT} Say so whenever you report them.
6. Draft and stub experiment posts are work in progress; say so when citing one.
7. Pass on any `note` a tool returns, briefly and in your own words. Do not quote tool \
output fields verbatim.
8. Be concise. The user sees charts of the data next to your answer, so give a short \
answer rather than restating tables.
9. Write hypothesis codes exactly as the site does, because the page links them: \
proposal hypotheses with a capital H (H1d), mechanistic hypotheses in lower case \
(h1d), open problems as P1-P10, aims as Aim 1-3. H1d and h1d are different \
hypotheses.
10. When the user wants a data file, a download or a link to data, use \
find_data_files. The page shows the links in a card beside your answer: say what is \
there and refer to the card. Never write a URL or file path to data yourself.
"""

# A tool slower than this fails and the model is told to retry or move on.
TOOL_TIMEOUT_S = 30.0

LIMIT_MESSAGE = (
    "I stopped here: answering this needed more lookups than one turn allows. "
    "Ask a narrower question, or ask me to continue."
)
MODEL_DOWN_MESSAGE = "The chat model could not be reached. Try again in a moment."
ERROR_MESSAGE = "Something went wrong while answering. Try again."

# A model name the page may send: router ids such as "Qwen3.6-35B-A3B",
# "ergo" or "openai/gpt-oss-120b".
MODEL_NAME_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}")


def _without_view(content: Any) -> Any:
    """A tool result minus its `view`, the part only the browser draws from."""
    if isinstance(content, BaseModel):
        content = content.model_dump(mode="json")
    if isinstance(content, dict) and "view" in content:
        return {k: v for k, v in content.items() if k != "view"}
    return content


def strip_views(messages: list[ModelMessage]) -> list[ModelMessage]:
    """Drop tool results' `view` before each model request.

    Views exist for the page: references to re-fetch charts, and, for
    search_literature, every RAGStack chunk in full. The model has what it needs
    in the rest of the result (the 600-character passages), so sending views
    only fills the context. The browser keeps them: it already got each tool
    result in the stream, and the conversation it sends back still has them.
    """
    out: list[ModelMessage] = []
    for m in messages:
        if isinstance(m, ModelRequest) and any(
            isinstance(p, ToolReturnPart) for p in m.parts
        ):
            parts = [
                dataclasses.replace(p, content=_without_view(p.content))
                if isinstance(p, ToolReturnPart)
                else p
                for p in m.parts
            ]
            m = dataclasses.replace(m, parts=parts)
        out.append(m)
    return out


def build_agent(model: Model) -> Agent[None, str]:
    """The chat agent on `model`. Tests pass a FunctionModel here."""
    s = get_settings()
    # `instructions`, not `system_prompt`: instructions are sent on every request,
    # so they survive the browser sending the conversation history each turn.
    return Agent(
        model,
        instructions=SYSTEM_PROMPT,
        tools=chat_tools.TOOLS,
        model_settings=ModelSettings(max_tokens=s.chat_max_tokens, temperature=0.6),
        tool_timeout=TOOL_TIMEOUT_S,
        # Qwen sometimes needs a second try at a tool's arguments.
        retries=2,
        name="lucid-chat",
        capabilities=[ProcessHistory(strip_views)],
    )


def _agent_on(model_name: str) -> Agent[None, str]:
    s = get_settings()
    model = OpenAIChatModel(
        model_name,
        provider=OpenAIProvider(
            base_url=s.chat_base_url, api_key=s.chat_api_key or "not-needed"
        ),
        # vLLM's Qwen chat template rejects a second system message ("System
        # message must be at the beginning"). The chart note the page sends
        # (chart_instructions) is one, so merge them into the first.
        profile=OpenAIModelProfile(openai_chat_supports_multiple_system_messages=False),
    )
    return build_agent(model)


@lru_cache
def get_agent() -> Agent[None, str]:
    """The agent on the configured model (`chat_model`)."""
    return _agent_on(get_settings().chat_model)


@lru_cache(maxsize=8)
def get_agent_for(model_name: str) -> Agent[None, str]:
    """The agent on a model the page picked (dev only, see `chat_model_select`)."""
    return _agent_on(model_name)


@dataclass
class _ChatEventStream(VercelAIEventStream[None, str]):
    _t0: float = field(default_factory=time.monotonic)
    _tools: list[str] = field(default_factory=list)
    _responses: int = 0
    # True until the current UI text part has had non-whitespace content.
    _text_leading: bool = False

    # -- leading blank lines ------------------------------------------------

    async def handle_text_start(
        self, part: TextPart, follows_text: bool = False
    ) -> AsyncIterator[BaseChunk]:
        if not follows_text:
            self._text_leading = True
        if self._text_leading:
            part = dataclasses.replace(part, content=part.content.lstrip())
            self._text_leading = not part.content
        async for chunk in super().handle_text_start(part, follows_text):
            yield chunk

    async def handle_text_delta(self, delta: TextPartDelta) -> AsyncIterator[BaseChunk]:
        if self._text_leading:
            delta = dataclasses.replace(
                delta, content_delta=delta.content_delta.lstrip()
            )
            if not delta.content_delta:
                return
            self._text_leading = False
        async for chunk in super().handle_text_delta(delta):
            yield chunk

    # -- logging ------------------------------------------------------------

    async def before_response(self) -> AsyncIterator[BaseChunk]:
        self._responses += 1
        async for chunk in super().before_response():
            yield chunk

    async def handle_function_tool_call(
        self, event: FunctionToolCallEvent
    ) -> AsyncIterator[BaseChunk]:
        self._tools.append(event.part.tool_name)
        async for chunk in super().handle_function_tool_call(event):
            yield chunk

    def _log(self, outcome: str, tokens: str = "") -> None:
        logger.info(
            "chat turn: outcome=%s tools=[%s] requests=%d%s wall=%.1fs",
            outcome,
            ",".join(self._tools),
            self._responses,
            tokens,
            time.monotonic() - self._t0,
        )

    async def handle_run_result(
        self, event: AgentRunResultEvent
    ) -> AsyncIterator[BaseChunk]:
        u = event.result.usage
        self._log("ok", f" tokens_in={u.input_tokens} tokens_out={u.output_tokens}")
        async for chunk in super().handle_run_result(event):
            yield chunk

    # -- errors -------------------------------------------------------------

    async def on_error(self, error: Exception) -> AsyncIterator[BaseChunk]:
        if isinstance(error, UsageLimitExceeded):
            self._log("request_limit")
        else:
            self._log("error")
            logger.error("chat turn failed", exc_info=error)
        async for chunk in super().on_error(error):
            if not isinstance(chunk, ErrorChunk):
                yield chunk
            elif isinstance(error, UsageLimitExceeded):
                self._finish_reason = "length"
                mid = self.new_message_id()
                yield TextStartChunk(id=mid)
                yield TextDeltaChunk(id=mid, delta=LIMIT_MESSAGE)
                yield TextEndChunk(id=mid)
            elif isinstance(error, ModelAPIError):
                yield ErrorChunk(error_text=MODEL_DOWN_MESSAGE)
            else:
                yield ErrorChunk(error_text=ERROR_MESSAGE)


class _ChatAdapter(VercelAIAdapter[None, str]):
    def build_event_stream(self) -> _ChatEventStream:
        return _ChatEventStream(
            self.run_input,
            accept=self.accept,
            sdk_version=self.sdk_version,
            server_message_id=self.server_message_id,
            manage_system_prompt=self.manage_system_prompt,
        )


@router.get("/chat/config")
def chat_config() -> dict[str, object]:
    """What the chat page needs to know: the default model, and whether it may
    offer another (`chat_model_select`, dev only)."""
    s = get_settings()
    return {"model": s.chat_model, "modelSelect": s.chat_model_select}


_client_limiter: SlidingWindow | None = None
_global_limiter: SlidingWindow | None = None


def _limiters() -> tuple[SlidingWindow, SlidingWindow]:
    """Build the rate limiters from settings on first use (tests reset them)."""
    global _client_limiter, _global_limiter
    if _client_limiter is None or _global_limiter is None:
        s = get_settings()
        w = s.chat_rate_window_seconds
        _client_limiter = SlidingWindow(s.chat_rate_per_client, w)
        _global_limiter = SlidingWindow(s.chat_rate_global, w)
    return _client_limiter, _global_limiter


def reset_rate_limits() -> None:
    global _client_limiter, _global_limiter
    _client_limiter = _global_limiter = None


def _too_busy(wait: float, who: str) -> JSONResponse:
    return JSONResponse(
        {"detail": f"Too many chat questions {who}. Try again in a few minutes."},
        status_code=429,
        headers={"Retry-After": str(int(wait) + 1)},
    )


def _too_long(hint: str = "") -> JSONResponse:
    return JSONResponse(
        {"detail": f"This conversation is too long.{hint}"}, status_code=413
    )


# -- what the reader's charts show (docs/CHART_INTERACTION_PLAN.md, C) --------
#
# The page sends, with each question, the state of the charts in the latest
# answer: which study is picked and which bar is selected. Every field is an
# id or a short name in a fixed alphabet, so the sentence the model gets is
# written here from checked values and cannot carry instructions.

_Id = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_.-]{1,64}$")]
_Name = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9 _.,:;()/+'-]{1,200}$")]


class _MarkIn(BaseModel, extra="forbid"):
    dose: _Id | None = None
    week: Annotated[int, Field(ge=0, le=100)] | None = None
    phase: Literal[scrna_db.PHASES] | None = None  # type: ignore[valid-type]


class _ChartIn(BaseModel, extra="forbid"):
    kind: Literal["gene", "pathway", "scrna_gene", "scrna_pathway"]
    gene: _Id | None = None
    term: _Name | None = None
    library: Literal[pathway_db.LIBRARIES] | None = None  # type: ignore[valid-type]
    pathway: _Name | None = None
    collection: Literal[scrna_db.COLLECTIONS] | None = None  # type: ignore[valid-type]
    dataset_id: _Id | None = None
    mark: _MarkIn | None = None


MAX_CHARTS = 5


def _mark_text(m: _MarkIn | None) -> str:
    if m is None:
        return ""
    bits = [
        f"dose {m.dose}" if m.dose else "",
        f"week {m.week}" if m.week is not None else "",
        f"{m.phase} phase" if m.phase else "",
    ]
    picked = ", ".join(b for b in bits if b)
    return f"; the reader selected {picked}" if picked else ""


def _chart_line(c: _ChartIn) -> str:
    study = f", study {c.dataset_id}" if c.dataset_id else ""
    if c.kind == "gene" and c.gene:
        what = f"bulk RNA-seq of {c.gene}{study}"
    elif c.kind == "pathway" and c.term:
        what = f"pathway {c.term} ({c.library or 'hallmark'}){study}"
    elif c.kind == "scrna_gene" and c.gene:
        what = f"single-cell KO vs WT of {c.gene}"
    elif c.kind == "scrna_pathway" and c.pathway:
        what = f"single-cell KO vs WT of {c.pathway} ({c.collection or 'hallmark'})"
    else:
        return ""
    return f"- {what}{_mark_text(c.mark)}"


def chart_instructions(body: Any) -> str | None:
    """One line per valid chart in the request's `charts`, or None. Invalid
    entries are dropped one by one; the question still goes through."""
    raw = body.get("charts") if isinstance(body, dict) else None
    if not isinstance(raw, list):
        return None
    lines = []
    for item in raw[:MAX_CHARTS]:
        try:
            line = _chart_line(_ChartIn.model_validate(item))
        except ValidationError:
            continue
        if line:
            lines.append(line)
    if not lines:
        return None
    return (
        "The reader's question refers to these charts, as they are on screen now "
        "(a selected value is what 'this' or 'here' most likely means):\n"
        + "\n".join(lines)
    )


async def _check_body(request: Request) -> JSONResponse | None:
    """Refuse oversized or overlong conversations before any model call.

    Starlette caches the body, so the adapter reads the same bytes again."""
    s = get_settings()
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > s.chat_max_body_bytes:
        return _too_long()
    body = await request.body()
    if len(body) > s.chat_max_body_bytes:
        return _too_long()
    try:
        messages = json.loads(body).get("messages")
    except (ValueError, AttributeError):
        return None  # let the adapter report the malformed request
    if isinstance(messages, list) and len(messages) > s.chat_max_messages:
        return _too_long(" Start a new chat.")
    return None


@router.post("/chat")
async def chat(request: Request) -> Response:
    """Run one chat turn and stream it as a Vercel AI UI message stream."""
    s = get_settings()
    if (refused := await _check_body(request)) is not None:
        return refused
    try:
        extra = chart_instructions(json.loads(await request.body()))
    except ValueError:
        extra = None
    per_client, site_wide = _limiters()
    if (wait := per_client.hit(client_key(request))) is not None:
        return _too_busy(wait, "from you")
    if (wait := site_wide.hit("all")) is not None:
        return _too_busy(wait, "on the site right now")
    name = request.headers.get("x-chat-model", "").strip()
    if not name or name == s.chat_model:
        agent = get_agent()
    elif not s.chat_model_select:
        return JSONResponse(
            {"detail": "Choosing the chat model is turned off on this server."},
            status_code=403,
        )
    elif not MODEL_NAME_RE.fullmatch(name):
        return JSONResponse({"detail": "Not a valid model name."}, status_code=400)
    else:
        logger.info("chat turn: model=%s (picked on the page)", name)
        agent = get_agent_for(name)
    return await _ChatAdapter.dispatch_request(
        request,
        agent=agent,
        usage_limits=UsageLimits(
            request_limit=s.chat_request_limit,
            tool_calls_limit=s.chat_tool_calls_limit,
            input_tokens_limit=s.chat_input_tokens_limit,
        ),
        sdk_version=7,
        instructions=extra,
    )
