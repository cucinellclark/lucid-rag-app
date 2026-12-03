"""Send questions through /api/chat against the live chat model, in-process.

Mounts the chat router in a TestClient, so it needs no running app. Prints the
stream chunk types in order (deltas collapsed), the tool calls and the answer.
Rerun when the model, vLLM or the adapter changes. Not part of pytest.

    uv run python scripts/chat_model_probe/live_chat.py "What is H1c?"
"""

from __future__ import annotations

import json
import sys
import time
from contextlib import asynccontextmanager
from typing import TYPE_CHECKING

from fastapi import FastAPI
from fastapi.testclient import TestClient

from lucid_rag.app import chat
from lucid_rag.app.expression import close_db
from lucid_rag.app.logging_config import setup_logging

if TYPE_CHECKING:
    from collections.abc import AsyncIterator

DEFAULT = [
    "What is the decisive test for H1c?",
    "How does CDKN1A respond to dose in RPE1?",
]


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    yield
    await close_db()  # in the loop that opened it


def main() -> None:
    setup_logging()
    app = FastAPI(lifespan=lifespan)
    app.include_router(chat.router)
    with TestClient(app) as client:
        for q in sys.argv[1:] or DEFAULT:
            ask(client, q)


def ask(client: TestClient, q: str) -> None:
    body = {
        "trigger": "submit-message",
        "id": "probe",
        "messages": [
            {"id": "u1", "role": "user", "parts": [{"type": "text", "text": q}]}
        ],
    }
    t0 = time.time()
    res = client.post("/api/chat", json=body)
    chunks = [
        json.loads(line[6:])
        for line in res.text.splitlines()
        if line.startswith("data: ") and line != "data: [DONE]"
    ]
    seq: list[str] = []
    for c in chunks:
        if not seq or seq[-1] != c["type"]:
            seq.append(c["type"])
    text = "".join(c["delta"] for c in chunks if c["type"] == "text-delta")
    calls = [
        (c["toolName"], c["input"])
        for c in chunks
        if c["type"] == "tool-input-available"
    ]
    outs = [
        c["output"].get("view") for c in chunks if c["type"] == "tool-output-available"
    ]
    errors = [c.get("errorText") for c in chunks if c["type"] == "error"]
    print(f"\n=== {q}  ({res.status_code}, {time.time() - t0:.1f}s)")
    print("parts:", " > ".join(seq))
    print("calls:", calls)
    print("views:", outs)
    if errors:
        print("errors:", errors)
    print("answer starts with newline:", text[:1] == "\n")
    print(text)


if __name__ == "__main__":
    main()
