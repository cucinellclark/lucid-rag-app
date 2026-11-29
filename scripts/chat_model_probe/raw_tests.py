"""Tool-calling tests against Qwen3.6 on mango:8004, over the raw OpenAI-compatible API.

T1 single call    one tool, one call (baseline, re-check of the 2026-11-29 probe)
T2 chain          answer needs tool B called with an argument only tool A returns
T3 parallel       two independent lookups; do both calls arrive in one message?
T4 stream         T2 with stream=true: reasoning, content and tool-call deltas
T5 no-tool        a question needing no tool; does it answer without calling one?
Each test runs N times. Tools are stubs with fixed data.
"""

import json
import sys
import time

import httpx

BASE = "http://mango.cels.anl.gov:8004/v1"
MODEL = "Qwen3.6-35B-A3B"
N = int(sys.argv[1]) if len(sys.argv) > 1 else 5
MAX_TOKENS = 6000

SYSTEM = (
    "You are the LUCID research assistant for a low-dose radiation biology program. "
    "Use the tools to look up hypotheses and data; never guess values a tool can return. "
    "Answer concisely and cite which tool results you used."
)

TOOLS = [
    {"type": "function", "function": {
        "name": "get_hypothesis",
        "description": "Get a LUCID hypothesis by id (e.g. 'h1c-p'): statement, decisive test, and its key molecular readout.",
        "parameters": {"type": "object", "properties": {"id": {"type": "string"}}, "required": ["id"]}}},
    {"type": "function", "function": {
        "name": "get_gene_expression",
        "description": "Differential expression (log2 fold change, padj) of one gene across doses in the RPE1 bulk RNA-seq experiments.",
        "parameters": {"type": "object", "properties": {"gene": {"type": "string", "description": "HGNC symbol"}}, "required": ["gene"]}}},
    {"type": "function", "function": {
        "name": "search_literature",
        "description": "Search the low-dose radiation literature; returns passages.",
        "parameters": {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]}}},
]

STUB = {
    "get_hypothesis": lambda a: {
        "id": a.get("id"), "label": "H1c · State-dependent gate",
        "statement": "A dose-dependent signalling gate, conditioned on cell state, converts damage into a response.",
        "decisive_test": "Dense sub-50 mGy ladder with gate-defining-dose scRNA-seq.",
        "key_readout_gene": "CDKN1A",
    },
    "get_gene_expression": lambda a: {
        "gene": a.get("gene"), "dataset": "rpe1_exp1",
        "rows": [{"dose": "dA", "log2FC": 0.08, "padj": 0.71}, {"dose": "dC", "log2FC": 0.62, "padj": 0.004},
                 {"dose": "dE", "log2FC": 1.41, "padj": 1e-9}],
    },
    "search_literature": lambda a: {"passages": [{"title": "p21 induction at low dose", "text": "CDKN1A induction is threshold-like below 100 mGy."}]},
}

client = httpx.Client(timeout=300)


def chat(messages, stream=False, **kw):
    body = {"model": MODEL, "messages": messages, "tools": TOOLS, "max_tokens": MAX_TOKENS, "temperature": 0.6, **kw}
    if not stream:
        r = client.post(f"{BASE}/chat/completions", json=body)
        r.raise_for_status()
        return r.json()
    body["stream"] = True
    body["stream_options"] = {"include_usage": True}
    return client.stream("POST", f"{BASE}/chat/completions", json=body)


def run_loop(user, max_turns=6):
    """Run the agent loop; return (calls made in order, final text, turns, usage, per-turn call counts)."""
    msgs = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": user}]
    calls, per_turn, usage = [], [], {"completion": 0, "reasoning_chars": 0}
    for turn in range(max_turns):
        res = chat(msgs)
        ch = res["choices"][0]
        m = ch["message"]
        usage["completion"] += res["usage"]["completion_tokens"]
        usage["reasoning_chars"] += len(m.get("reasoning") or m.get("reasoning_content") or "")
        tcs = m.get("tool_calls") or []
        per_turn.append(len(tcs))
        if not tcs:
            return calls, m.get("content") or "", turn + 1, usage, per_turn, ch["finish_reason"]
        msgs.append({"role": "assistant", "content": m.get("content"), "tool_calls": tcs})
        for tc in tcs:
            name = tc["function"]["name"]
            args = json.loads(tc["function"]["arguments"])  # raises if malformed
            calls.append((name, args))
            msgs.append({"role": "tool", "tool_call_id": tc["id"], "content": json.dumps(STUB[name](args))})
    return calls, "", max_turns, usage, per_turn, "max_turns"


def t1():
    calls, text, turns, u, pt, fr = run_loop("Get hypothesis h1c-p and give me its decisive test.")
    ok = calls[:1] == [("get_hypothesis", {"id": "h1c-p"})] and "50 mGy" in text
    return ok, f"calls={calls} turns={turns} tokens={u['completion']}"


def t2():
    calls, text, turns, u, pt, fr = run_loop(
        "What is the key molecular readout for hypothesis h1c-p, and how does that gene respond across doses in RPE1? "
        "Look both up.")
    names = [c[0] for c in calls]
    ok = ("get_hypothesis" in names and ("get_gene_expression", {"gene": "CDKN1A"}) in calls
          and names.index("get_hypothesis") < names.index("get_gene_expression") and "1.41" in text)
    return ok, f"calls={[(n, list(a.values())) for n, a in calls]} turns={turns} per_turn={pt} tokens={u['completion']} final={fr}"


def t3():
    calls, text, turns, u, pt, fr = run_loop("Compare CDKN1A and MDM2 expression across doses in RPE1.")
    genes = sorted(a.get("gene", "").upper() for n, a in calls if n == "get_gene_expression")
    both = genes == ["CDKN1A", "MDM2"]
    parallel = pt and pt[0] >= 2
    return both, f"genes={genes} parallel_in_one_msg={bool(parallel)} per_turn={pt} tokens={u['completion']}"


def t4():
    msgs = [{"role": "system", "content": SYSTEM},
            {"role": "user", "content": "What is the key molecular readout for hypothesis h1c-p? Look it up."}]
    counts = {"reasoning": 0, "content": 0, "tool": 0}
    args, name, first, finish, t0 = "", None, {}, None, time.time()
    with chat(msgs, stream=True) as r:
        r.raise_for_status()
        for line in r.iter_lines():
            if not line.startswith("data: ") or line == "data: [DONE]":
                continue
            ev = json.loads(line[6:])
            if not ev.get("choices"):
                continue
            ch = ev["choices"][0]
            d = ch.get("delta", {})
            for k, key in (("reasoning", "reasoning"), ("reasoning", "reasoning_content"), ("content", "content")):
                if d.get(key):
                    counts[k] += 1
                    first.setdefault(k, round(time.time() - t0, 2))
            for tc in d.get("tool_calls") or []:
                counts["tool"] += 1
                first.setdefault("tool", round(time.time() - t0, 2))
                fn = tc.get("function", {})
                name = fn.get("name") or name
                args += fn.get("arguments") or ""
            finish = ch.get("finish_reason") or finish
    try:
        parsed = json.loads(args)
    except json.JSONDecodeError:
        parsed = None
    ok = name == "get_hypothesis" and parsed == {"id": "h1c-p"} and finish == "tool_calls"
    return ok, f"deltas={counts} first_at_s={first} tool={name} args={args!r} finish={finish}"


def t5():
    calls, text, turns, u, pt, fr = run_loop("In one sentence, what does LNT stand for?")
    return not calls and "linear" in text.lower(), f"calls={calls} text={text[:80]!r}"


TESTS = {"T1 single": t1, "T2 chain": t2, "T3 parallel": t3, "T4 stream": t4, "T5 no-tool": t5}

if __name__ == "__main__":
    only = sys.argv[2:] or list(TESTS)
    for label, fn in TESTS.items():
        if label.split()[0] not in only and label not in only:
            continue
        passed = 0
        for i in range(N):
            t0 = time.time()
            try:
                ok, info = fn()
            except Exception as e:  # report and continue
                ok, info = False, f"ERROR {type(e).__name__}: {e}"
            passed += ok
            print(f"{label} run{i + 1}: {'PASS' if ok else 'FAIL'} {time.time() - t0:.1f}s {info}", flush=True)
        print(f"== {label}: {passed}/{N}\n", flush=True)
