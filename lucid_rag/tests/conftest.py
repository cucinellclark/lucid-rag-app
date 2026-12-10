from __future__ import annotations

from typing import TYPE_CHECKING

import pytest

from lucid_rag.app import auth, chat

if TYPE_CHECKING:
    from collections.abc import Iterator


@pytest.fixture(autouse=True)
def _fresh_rate_limits() -> Iterator[None]:
    """Rate limits are per process; start every test with empty counts."""
    chat.reset_rate_limits()
    auth.login_limiter.reset()
    yield
    chat.reset_rate_limits()
    auth.login_limiter.reset()
