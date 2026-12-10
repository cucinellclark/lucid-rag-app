"""Cost caps on /api/chat: rate limits, body size, message count, usage limits."""

from __future__ import annotations

from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient
from pydantic_ai.models.function import AgentInfo, FunctionModel

from lucid_rag.app import chat
from lucid_rag.app.config import get_settings
from lucid_rag.app.ratelimit import SlidingWindow


async def _hello(messages: list[Any], info: AgentInfo):  # type: ignore[no-untyped-def]
    yield "hello"


def _client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    agent = chat.build_agent(FunctionModel(stream_function=_hello))
    monkeypatch.setattr(chat, "get_agent", lambda: agent)
    app = FastAPI()
    app.include_router(chat.router)
    return TestClient(app)


def _body(n: int = 1, text: str = "hi") -> dict[str, Any]:
    return {
        "trigger": "submit-message",
        "id": "chat-1",
        "messages": [
            {"id": f"m{i}", "role": "user", "parts": [{"type": "text", "text": text}]}
            for i in range(n)
        ],
    }


def test_per_client_rate_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "chat_rate_per_client", 2)
    c = _client(monkeypatch)
    assert c.post("/api/chat", json=_body()).status_code == 200
    assert c.post("/api/chat", json=_body()).status_code == 200
    res = c.post("/api/chat", json=_body())
    assert res.status_code == 429
    assert "Retry-After" in res.headers
    assert "from you" in res.json()["detail"]


def test_global_rate_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "chat_rate_global", 1)
    c = _client(monkeypatch)
    assert c.post("/api/chat", json=_body()).status_code == 200
    assert c.post("/api/chat", json=_body()).status_code == 429


def test_too_many_messages_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "chat_max_messages", 3)
    c = _client(monkeypatch)
    assert c.post("/api/chat", json=_body(4)).status_code == 413
    assert c.post("/api/chat", json=_body(3)).status_code == 200


def test_oversized_body_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "chat_max_body_bytes", 1000)
    c = _client(monkeypatch)
    assert c.post("/api/chat", json=_body(text="x" * 2000)).status_code == 413


def test_refused_requests_do_not_count(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "chat_rate_per_client", 1)
    monkeypatch.setattr(get_settings(), "chat_max_messages", 1)
    c = _client(monkeypatch)
    assert c.post("/api/chat", json=_body(2)).status_code == 413
    assert c.post("/api/chat", json=_body(1)).status_code == 200


def test_usage_limits_include_tool_calls_and_tokens(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen: dict[str, Any] = {}

    async def fake_dispatch(request: Any, **kwargs: Any) -> Any:
        seen.update(kwargs)
        return JSONResponse({})

    monkeypatch.setattr(chat._ChatAdapter, "dispatch_request", fake_dispatch)
    monkeypatch.setattr(get_settings(), "chat_tool_calls_limit", 7)
    monkeypatch.setattr(get_settings(), "chat_input_tokens_limit", 1234)
    _client(monkeypatch).post("/api/chat", json=_body())
    limits = seen["usage_limits"]
    assert limits.tool_calls_limit == 7
    assert limits.input_tokens_limit == 1234


def test_sliding_window_frees_slots() -> None:
    w = SlidingWindow(limit=2, window=10)
    assert w.hit("a", now=0) is None
    assert w.hit("a", now=1) is None
    assert w.hit("a", now=2) == pytest.approx(8)
    assert w.hit("b", now=2) is None
    assert w.hit("a", now=10.5) is None
