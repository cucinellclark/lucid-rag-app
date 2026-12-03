# Chat model probe

Tool-calling tests for the chat model (Qwen3.6-35B-A3B on mango:8004), with stub
tools that return fixed data. Results from 2026-11-29 are in INTERFACE_PLAN.md,
"Model tests". Rerun when the model or vLLM on mango changes. Not part of pytest.

    .venv/bin/python scripts/chat_model_probe/raw_tests.py 5        # T1-T5, 5 runs each
    .venv/bin/python scripts/chat_model_probe/stress_tests.py 3     # S1-S5
    uv run --no-project --python 3.12 --with "pydantic-ai-slim[openai]" \
        python scripts/chat_model_probe/pai_tests.py 3              # pydantic-ai, streamed

Pass test names to run a subset, e.g. `raw_tests.py 3 T2 T4`.

`live_chat.py` sends questions through the real `/api/chat` route and tools,
mounted in a TestClient, so it needs no running app. It prints the stream part
order, the tool calls and the answer.

    uv run python scripts/chat_model_probe/live_chat.py "What is H1c?" "How does CDKN1A respond to dose?"
