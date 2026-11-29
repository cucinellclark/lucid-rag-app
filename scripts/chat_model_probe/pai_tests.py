"""The same chain and parallel tasks through pydantic-ai, streamed with Agent.iter /
run_stream_events. Checks that pydantic-ai drives the tool loop, surfaces the
reasoning as thinking parts, and that the event stream carries text, tool calls
and tool results as separate events (what /api/chat will forward to the browser)."""

import asyncio
import collections
import sys
import time

import pydantic_ai
from pydantic_ai import Agent
from pydantic_ai.models.openai import OpenAIChatModel
from pydantic_ai.providers.openai import OpenAIProvider
from pydantic_ai.settings import ModelSettings

N = int(sys.argv[1]) if len(sys.argv) > 1 else 3
print("pydantic-ai", pydantic_ai.__version__)

model = OpenAIChatModel(
    "Qwen3.6-35B-A3B",
    provider=OpenAIProvider(base_url="http://mango.cels.anl.gov:8004/v1", api_key="not-needed"),
)
agent = Agent(
    model,
    system_prompt=(
        "You are the LUCID research assistant for a low-dose radiation biology program. "
        "Use the tools to look up hypotheses and data; never guess values a tool can return. Answer concisely."
    ),
    model_settings=ModelSettings(max_tokens=6000, temperature=0.6),
)


@agent.tool_plain
def get_hypothesis(id: str) -> dict:
    """Get a LUCID hypothesis by id (e.g. 'h1c-p'): statement, decisive test, and its key molecular readout."""
    return {"id": id, "label": "H1c · State-dependent gate", "key_readout_gene": "CDKN1A",
            "decisive_test": "Dense sub-50 mGy ladder with gate-defining-dose scRNA-seq."}


@agent.tool_plain
def get_gene_expression(gene: str) -> dict:
    """Differential expression (log2 fold change, padj) of one gene across doses in the RPE1 bulk RNA-seq experiments."""
    return {"gene": gene, "rows": [{"dose": "dA", "log2FC": 0.08, "padj": 0.71}, {"dose": "dE", "log2FC": 1.41, "padj": 1e-9}]}


async def run(prompt):
    events = collections.Counter()
    calls = []
    t0 = time.time()
    async with agent.run_stream_events(prompt) as stream:
        async for ev in stream:
            kind = type(ev).__name__
            if kind == "PartDeltaEvent":
                kind += ":" + type(ev.delta).__name__
            elif kind == "PartStartEvent":
                kind += ":" + type(ev.part).__name__
            elif kind == "FunctionToolCallEvent":
                calls.append((ev.part.tool_name, ev.part.args_as_dict()))
            elif kind == "AgentRunResultEvent":
                result = ev.result
            events[kind] += 1
    return calls, result.output, dict(events), time.time() - t0


async def main():
    tasks = {
        "chain": ("What is the key molecular readout for hypothesis h1c-p, and how does that gene respond across doses in RPE1?",
                  lambda calls, out: ("get_gene_expression", {"gene": "CDKN1A"}) in calls and "1.41" in out),
        "parallel": ("Compare CDKN1A and MDM2 expression across doses in RPE1.",
                     lambda calls, out: sorted(a["gene"].upper() for n, a in calls if n == "get_gene_expression") == ["CDKN1A", "MDM2"]),
    }
    for name, (prompt, check) in tasks.items():
        passed = 0
        for i in range(N):
            try:
                calls, out, events, dt = await run(prompt)
                ok = check(calls, out)
                info = f"calls={calls} events={events} out={out.strip()[:90]!r}"
            except Exception as e:
                ok, dt, info = False, 0, f"ERROR {type(e).__name__}: {e}"
            passed += ok
            print(f"{name} run{i + 1}: {'PASS' if ok else 'FAIL'} {dt:.1f}s {info}", flush=True)
        print(f"== {name}: {passed}/{N}\n", flush=True)


asyncio.run(main())
