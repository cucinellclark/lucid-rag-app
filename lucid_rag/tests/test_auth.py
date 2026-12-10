"""Server-side login: what each AUTH_MODE protects, the cookie, and the hash."""

from __future__ import annotations

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from lucid_rag.app import auth
from lucid_rag.app.config import get_settings

PASSWORD = "correct horse"
SECRET = "test-secret-0123456789"


def _app() -> FastAPI:
    app = FastAPI()
    app.add_middleware(auth.AuthMiddleware)
    app.include_router(auth.router)

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/api/data")
    def data() -> dict[str, int]:
        return {"x": 1}

    @app.put("/api/data")
    def write() -> dict[str, bool]:
        return {"saved": True}

    @app.post("/api/chat")
    def chat() -> dict[str, bool]:
        return {"answered": True}

    @app.get("/static/doc.html")
    def doc() -> dict[str, bool]:
        return {"doc": True}

    return app


@pytest.fixture
def configure(monkeypatch: pytest.MonkeyPatch):  # type: ignore[no-untyped-def]
    def _set(
        mode: str, *, password_hash: str | None = None, secret: str = SECRET
    ) -> TestClient:
        s = get_settings()
        monkeypatch.setattr(s, "auth_mode", mode)
        monkeypatch.setattr(
            s,
            "site_password_hash",
            auth.hash_password(PASSWORD, n=2**10)
            if password_hash is None
            else password_hash,
        )
        monkeypatch.setattr(s, "session_secret", secret)
        return TestClient(_app())

    return _set


def test_off_leaves_everything_open(configure) -> None:  # type: ignore[no-untyped-def]
    c = configure("off")
    assert c.get("/api/data").status_code == 200
    assert c.put("/api/data").status_code == 200
    assert c.post("/api/chat").status_code == 200
    assert c.get("/api/auth/status").json() == {"mode": "off", "authenticated": False}


def test_writes_protects_chat_and_changes_only(configure) -> None:  # type: ignore[no-untyped-def]
    c = configure("writes")
    assert c.get("/api/data").status_code == 200
    assert c.get("/static/doc.html").status_code == 200
    assert c.put("/api/data").status_code == 401
    assert c.post("/api/chat").status_code == 401
    assert c.post("/api/auth/login", json={"password": PASSWORD}).status_code == 200
    assert c.put("/api/data").status_code == 200
    assert c.post("/api/chat").status_code == 200


def test_all_protects_reads_but_not_health_or_login(configure) -> None:  # type: ignore[no-untyped-def]
    c = configure("all")
    assert c.get("/api/health").status_code == 200
    assert c.get("/api/auth/status").status_code == 200
    assert c.get("/api/data").status_code == 401
    assert c.get("/static/doc.html").status_code == 401
    c.post("/api/auth/login", json={"password": PASSWORD})
    assert c.get("/api/data").status_code == 200
    assert c.get("/api/auth/status").json() == {"mode": "all", "authenticated": True}


def test_wrong_password_is_refused(configure) -> None:  # type: ignore[no-untyped-def]
    c = configure("all")
    res = c.post("/api/auth/login", json={"password": "nope"})
    assert res.status_code == 401
    assert auth.COOKIE_NAME not in res.cookies
    assert c.get("/api/data").status_code == 401


def test_cookie_is_httponly_and_logout_clears_it(configure) -> None:  # type: ignore[no-untyped-def]
    c = configure("all")
    res = c.post("/api/auth/login", json={"password": PASSWORD})
    header = res.headers["set-cookie"].lower()
    assert "httponly" in header and "samesite=lax" in header
    c.post("/api/auth/logout")
    assert c.get("/api/data").status_code == 401


def test_forged_or_expired_cookie_is_refused(configure) -> None:  # type: ignore[no-untyped-def]
    c = configure("all")
    c.cookies.set(auth.COOKIE_NAME, "9999999999.forged")
    assert c.get("/api/data").status_code == 401
    expired = auth.make_session(SECRET, ttl_hours=1, now=0)
    c.cookies.set(auth.COOKIE_NAME, expired)
    assert c.get("/api/data").status_code == 401
    other_secret = auth.make_session("another-secret", ttl_hours=1)
    c.cookies.set(auth.COOKIE_NAME, other_secret)
    assert c.get("/api/data").status_code == 401


def test_missing_config_fails_closed(configure) -> None:  # type: ignore[no-untyped-def]
    c = configure("all", password_hash="", secret="")
    assert c.get("/api/data").status_code == 503
    assert c.post("/api/auth/login", json={"password": PASSWORD}).status_code == 503


def test_unknown_mode_fails_closed(configure) -> None:  # type: ignore[no-untyped-def]
    c = configure("sometimes")
    assert c.get("/api/data").status_code == 401


def test_login_attempts_are_rate_limited(configure) -> None:  # type: ignore[no-untyped-def]
    c = configure("all")
    codes = [
        c.post("/api/auth/login", json={"password": "x"}).status_code for _ in range(11)
    ]
    assert codes[:10] == [401] * 10
    assert codes[10] == 429


def test_hash_round_trip() -> None:
    stored = auth.hash_password(PASSWORD, n=2**10)
    assert stored.startswith("scrypt$")
    assert auth.verify_password(PASSWORD, stored)
    assert not auth.verify_password(PASSWORD + "!", stored)
    assert not auth.verify_password(PASSWORD, "not-a-hash")
