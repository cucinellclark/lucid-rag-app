"""The reverse proxies must only ever reach their configured upstream."""

from __future__ import annotations

from types import SimpleNamespace

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from lucid_rag.app import proxy

GATEWAY = "http://gateway.test:8003"
RAGSTACK = "http://ragstack.test:9000/ragstack/lucid-next/api"


@pytest.fixture
def sent(monkeypatch: pytest.MonkeyPatch) -> list[httpx.Request]:
    """Upstream requests the proxy issued, captured instead of sent."""
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(200, stream=httpx.ByteStream(b"upstream-ok"))

    monkeypatch.setattr(
        proxy,
        "_make_client",
        lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler)),
    )
    monkeypatch.setattr(
        proxy,
        "get_settings",
        lambda: SimpleNamespace(
            llm_gateway_url=GATEWAY,
            ragstack_base_url=RAGSTACK,
            ragstack_api_key="test-key",
        ),
    )
    return requests


@pytest.fixture
def client(sent: list[httpx.Request]) -> TestClient:
    app = FastAPI()
    app.include_router(proxy.router)
    return TestClient(app)


def test_llm_chat_completions_is_forwarded_to_gateway(
    client: TestClient, sent: list[httpx.Request]
) -> None:
    res = client.post("/llm-api/v1/chat/completions?x=1", json={"model": "m"})
    assert res.status_code == 200
    assert res.content == b"upstream-ok"
    assert [str(r.url) for r in sent] == [f"{GATEWAY}/v1/chat/completions?x=1"]
    assert "x-api-key" not in sent[0].headers


@pytest.mark.parametrize(
    "path",
    [
        "/llm-api/http://127.0.0.1:1/secret",
        "/llm-api/http:%2F%2F127.0.0.1:1/secret",
        "/llm-api/HTTP://evil.test/x",
        "/llm-api/https://evil.test/x",
        "/llm-api/%20http://evil.test/x",
        "/llm-api//evil.test/x",
        "/llm-api/v1/models",
        "/llm-api/v1/chat/completions/extra",
    ],
)
def test_llm_proxy_refuses_everything_off_the_allowlist(
    client: TestClient, sent: list[httpx.Request], path: str
) -> None:
    assert client.post(path, json={}).status_code == 404
    assert sent == []


@pytest.mark.parametrize("method", ["GET", "PUT", "PATCH", "DELETE"])
def test_llm_proxy_refuses_other_methods(
    client: TestClient, sent: list[httpx.Request], method: str
) -> None:
    assert client.request(method, "/llm-api/v1/chat/completions").status_code == 405
    assert sent == []


def test_ragstack_proxy_injects_key_and_keeps_base_prefix(
    client: TestClient, sent: list[httpx.Request]
) -> None:
    assert client.get("/v1/search?q=p53").status_code == 200
    assert str(sent[0].url) == f"{RAGSTACK}/v1/search?q=p53"
    assert sent[0].headers["x-api-key"] == "test-key"


@pytest.mark.parametrize(
    "path",
    ["/v1/http://127.0.0.1:1/secret", "/v1/a%5Cb", "/v1/a%09b", "/v1/a%20b"],
)
def test_ragstack_proxy_refuses_suspicious_paths(
    client: TestClient, sent: list[httpx.Request], path: str
) -> None:
    assert client.get(path).status_code == 400
    assert sent == []


@pytest.mark.parametrize(
    "path",
    [
        "http://169.254.169.254/latest",
        "https://evil.test/x",
        "HTTP://evil.test/x",
        " http://evil.test/x",
        "\\\\evil.test\\x",
        "a\tb",
    ],
)
def test_join_base_rejects_paths_that_could_change_the_host(path: str) -> None:
    with pytest.raises(proxy.ProxyPathError):
        proxy._join_base(GATEWAY, path)


@pytest.mark.parametrize(
    "path",
    ["v1/x", "/v1/x", "//evil.test/x", "http:/evil.test/x", "@evil.test/x", "v1/a:b@c"],
)
def test_join_base_always_stays_on_the_base_origin(path: str) -> None:
    for base in (GATEWAY, RAGSTACK, RAGSTACK + "/"):
        url = proxy._join_base(base, path)
        assert url.startswith(base.rstrip("/") + "/")
        assert httpx.URL(url).host == httpx.URL(base).host
        assert httpx.URL(url).port == httpx.URL(base).port
