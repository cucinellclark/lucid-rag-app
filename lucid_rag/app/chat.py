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
"""

from __future__ import annotations

import dataclasses
import logging
import time
from dataclasses import dataclass, field
from functools import lru_cache
from typing import TYPE_CHECKING

import pydantic_ai
from fastapi import APIRouter, Request
from pydantic_ai import Agent
from pydantic_ai.exceptions import ModelAPIError, UsageLimitExceeded
from pydantic_ai.models.openai import OpenAIChatModel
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
from lucid_rag.app.config import get_settings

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
"""

# A tool slower than this fails and the model is told to retry or move on.
TOOL_TIMEOUT_S = 30.0

LIMIT_MESSAGE = (
    "I stopped here: answering this needed more lookups than one turn allows. "
    "Ask a narrower question, or ask me to continue."
)
MODEL_DOWN_MESSAGE = "The chat model could not be reached. Try again in a moment."
ERROR_MESSAGE = "Something went wrong while answering. Try again."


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
    )


@lru_cache
def get_agent() -> Agent[None, str]:
    s = get_settings()
    model = OpenAIChatModel(
        s.chat_model,
        provider=OpenAIProvider(
            base_url=s.chat_base_url, api_key=s.chat_api_key or "not-needed"
        ),
    )
    return build_agent(model)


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


@router.post("/chat")
async def chat(request: Request) -> Response:
    """Run one chat turn and stream it as a Vercel AI UI message stream."""
    s = get_settings()
    return await _ChatAdapter.dispatch_request(
        request,
        agent=get_agent(),
        usage_limits=UsageLimits(request_limit=s.chat_request_limit),
        sdk_version=7,
    )
