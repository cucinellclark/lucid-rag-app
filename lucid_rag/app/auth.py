"""Shared-password login, checked on the server.

AUTH_MODE in .env picks what the login protects:
- off (default): nothing; the site and API are public.
- writes: POST /api/chat and every other /api request that changes data
  (anything but GET, HEAD, OPTIONS), such as Cell Painting annotations.
- all: every /api route, the /static documents and /graph. The SPA shell
  stays public so it can show the login page.
/api/health and /api/auth/* are always open.

The password is stored only as an scrypt hash (SITE_PASSWORD_HASH; make one
with `python scripts/hash_password.py`). A successful login sets an HttpOnly
cookie holding an expiry time signed with SESSION_SECRET. Changing the secret
signs everyone out. If a mode is on but the hash or secret is missing, the
protected routes answer 503 rather than open up.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import logging
import secrets
import time
from typing import TYPE_CHECKING

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.middleware.base import BaseHTTPMiddleware

from lucid_rag.app.config import get_settings
from lucid_rag.app.ratelimit import SlidingWindow, client_key

if TYPE_CHECKING:
    from starlette.middleware.base import RequestResponseEndpoint
    from starlette.responses import Response

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/auth", tags=["auth"])

COOKIE_NAME = "ldkb_session"
MODES = ("off", "writes", "all")
_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
_ALWAYS_OPEN = ("/api/health", "/api/auth/")

# Ten wrong (or right) passwords per client per ten minutes.
login_limiter = SlidingWindow(limit=10, window=600)


# -- password hashes --------------------------------------------------------

_SCRYPT_N, _SCRYPT_R, _SCRYPT_P = 2**15, 8, 1


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).decode().rstrip("=")


def _unb64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def hash_password(password: str, *, n: int = _SCRYPT_N) -> str:
    """Return `scrypt$n$r$p$salt$hash` for storing in SITE_PASSWORD_HASH."""
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode(),
        salt=salt,
        n=n,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
        maxmem=128 * n * _SCRYPT_R * 2,
        dklen=32,
    )
    return f"scrypt${n}${_SCRYPT_R}${_SCRYPT_P}${_b64(salt)}${_b64(digest)}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, n_s, r_s, p_s, salt_s, digest_s = stored.split("$")
        if scheme != "scrypt":
            return False
        n, r, p = int(n_s), int(r_s), int(p_s)
        expected = _unb64(digest_s)
        actual = hashlib.scrypt(
            password.encode(),
            salt=_unb64(salt_s),
            n=n,
            r=r,
            p=p,
            maxmem=128 * n * r * 2,
            dklen=len(expected),
        )
    except (ValueError, TypeError):
        logger.error("SITE_PASSWORD_HASH is malformed; no password can log in")
        return False
    return hmac.compare_digest(actual, expected)


# -- session cookie ---------------------------------------------------------


def _sign(expiry: int, secret: str) -> str:
    mac = hmac.new(secret.encode(), f"v1:{expiry}".encode(), hashlib.sha256)
    return _b64(mac.digest())


def make_session(secret: str, ttl_hours: float, now: float | None = None) -> str:
    expiry = int((time.time() if now is None else now) + ttl_hours * 3600)
    return f"{expiry}.{_sign(expiry, secret)}"


def session_valid(value: str | None, secret: str, now: float | None = None) -> bool:
    if not value or not secret:
        return False
    exp_s, _, sig = value.partition(".")
    if not exp_s.isdigit():
        return False
    expiry = int(exp_s)
    if expiry <= (time.time() if now is None else now):
        return False
    return hmac.compare_digest(sig, _sign(expiry, secret))


# -- what is protected ------------------------------------------------------


def auth_mode() -> str:
    mode = get_settings().auth_mode.strip().lower()
    return mode if mode in MODES else "all"  # an unknown value fails closed


def is_protected(path: str, method: str, mode: str) -> bool:
    if mode == "off" or path.startswith(_ALWAYS_OPEN):
        return False
    if mode == "writes":
        return path.startswith("/api/") and method.upper() not in _SAFE_METHODS
    # mode == "all"
    return path.startswith(("/api/", "/static/")) or path == "/graph"


def configured() -> bool:
    s = get_settings()
    return bool(s.site_password_hash and s.session_secret)


def is_authenticated(request: Request) -> bool:
    return session_valid(
        request.cookies.get(COOKIE_NAME), get_settings().session_secret
    )


class AuthMiddleware(BaseHTTPMiddleware):
    async def dispatch(
        self, request: Request, call_next: RequestResponseEndpoint
    ) -> Response:
        if is_protected(request.url.path, request.method, auth_mode()):
            if not configured():
                return JSONResponse(
                    {"detail": "Login is turned on but not configured on this server."},
                    status_code=503,
                )
            if not is_authenticated(request):
                return JSONResponse({"detail": "Log in first."}, status_code=401)
        return await call_next(request)


def check_config() -> None:
    """Log, once at startup, what the login protects and whether it can work."""
    mode = auth_mode()
    if get_settings().auth_mode.strip().lower() not in MODES:
        logger.error("AUTH_MODE=%r is not off, writes or all; using all", mode)
    if mode == "off":
        logger.info("Login is off: the site and API are public")
    elif not configured():
        logger.error(
            "AUTH_MODE=%s but SITE_PASSWORD_HASH or SESSION_SECRET is empty: "
            "protected routes will answer 503",
            mode,
        )
    else:
        logger.info("Login protects: %s", mode)


# -- routes -----------------------------------------------------------------


class LoginIn(BaseModel):
    password: str


@router.get("/status")
def status(request: Request) -> dict[str, object]:
    """What the page needs: which mode is on and whether this browser is in."""
    return {"mode": auth_mode(), "authenticated": is_authenticated(request)}


@router.post("/login")
def login(body: LoginIn, request: Request) -> JSONResponse:
    s = get_settings()
    if not configured():
        return JSONResponse(
            {"detail": "Login is not configured on this server."}, status_code=503
        )
    wait = login_limiter.hit(client_key(request))
    if wait is not None:
        return JSONResponse(
            {"detail": "Too many attempts. Try again in a few minutes."},
            status_code=429,
            headers={"Retry-After": str(int(wait) + 1)},
        )
    if not verify_password(body.password, s.site_password_hash):
        return JSONResponse({"detail": "Incorrect password."}, status_code=401)
    res = JSONResponse({"mode": auth_mode(), "authenticated": True})
    res.set_cookie(
        COOKIE_NAME,
        make_session(s.session_secret, s.session_ttl_hours),
        max_age=int(s.session_ttl_hours * 3600),
        httponly=True,
        secure=request.url.scheme == "https",
        samesite="lax",
        path="/",
    )
    return res


@router.post("/logout")
def logout() -> JSONResponse:
    res = JSONResponse({"mode": auth_mode(), "authenticated": False})
    res.delete_cookie(COOKIE_NAME, path="/")
    return res
