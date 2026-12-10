"""In-memory sliding-window rate limits.

The app runs as one uvicorn process, so a per-process counter is enough. With
several workers each would keep its own count and the effective limit would be
that many times higher.

Clients are keyed by `request.client.host`. Uvicorn rewrites it from
X-Forwarded-For only when the request comes from an address in
FORWARDED_ALLOW_IPS (127.0.0.1 by default), so a reverse proxy on the same host
gives each visitor their own count and nobody can spoof one from outside.
"""

from __future__ import annotations

import time
from collections import deque
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from fastapi import Request


def client_key(request: Request) -> str:
    return request.client.host if request.client else "unknown"


class SlidingWindow:
    """Allow at most `limit` hits per key in any `window` seconds."""

    def __init__(self, limit: int, window: float) -> None:
        self.limit = limit
        self.window = window
        self._hits: dict[str, deque[float]] = {}

    def hit(self, key: str, now: float | None = None) -> float | None:
        """Count one hit. Return None if allowed, else seconds until a slot frees."""
        if self.limit <= 0:
            return None
        now = time.monotonic() if now is None else now
        q = self._hits.setdefault(key, deque())
        while q and q[0] <= now - self.window:
            q.popleft()
        if len(q) >= self.limit:
            return q[0] + self.window - now
        q.append(now)
        if len(self._hits) > 10_000:
            self._prune(now)
        return None

    def _prune(self, now: float) -> None:
        stale = [
            k for k, q in self._hits.items() if not q or q[-1] <= now - self.window
        ]
        for k in stale:
            del self._hits[k]

    def reset(self) -> None:
        self._hits.clear()
