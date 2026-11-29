"""Harder tool-calling tests closer to the real /api/chat: the full Phase 2 tool set.

S1 routing     8 prompts, each with an expected first tool, across all 9 tools
S2 big result  a ~400-row expression table (~25k tokens); can it find one value?
S3 recovery    the tool returns "gene not found" for a misspelt symbol
S4 follow-up   a second turn that only makes sense with the first turn's context
S5 concurrency 6 chain requests at once; latency vs a single one
"""

import json
import random
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import httpx

BASE = "http://mango.cels.anl.gov:8004/v1"
MODEL = "Qwen3.6-35B-A3B"
N = int(sys.argv[1]) if len(sys.argv) > 1 else 3

SYSTEM = (
    "You are the LUCID research assistant for a low-dose radiation biology program. "
    "Use the tools to look up literature, hypotheses, experiments and data; never guess values a tool can return. "
    "If a tool reports an error, fix the arguments and retry when you can. Answer concisely."
)


def fn(name, desc, props, req):
    return {"type": "function", "function": {"name": name, "description": desc,
            "parameters": {"type": "object", "properties": props, "required": req}}}


S = {"type": "string"}
TOOLS = [
    fn("search_literature", "Search the low-dose radiation literature corpus; returns ranked passages with citations.", {"query": S}, ["query"]),
    fn("get_gene_expression", "Bulk RNA-seq differential expression (log2FC, padj) for one gene across doses and weeks in every RPE1/HUVEC/fibroblast study.", {"gene": {"type": "string", "description": "HGNC symbol"}}, ["gene"]),
    fn("get_pathway_scores", "GSEA normalised enrichment scores (NES, FDR) for one pathway term across doses and weeks.", {"term": S, "library": {"type": "string", "enum": ["hallmark", "reactome", "kegg"]}}, ["term", "library"]),
    fn("get_scrna_gene", "Single-cell (RPE1 Exp 4, week 9) pseudobulk log2FC for one gene by dose, genotype (KO vs WT) and cell-cycle phase.", {"gene": S}, ["gene"]),
    fn("get_scrna_pathway", "Single-cell (RPE1 Exp 4, week 9) pathway NES by dose and genotype.", {"term": S}, ["term"]),
    fn("get_mutations", "DNA-seq SNP and indel counts per library for RPE1 experiments 1-4 by week and dose.", {"experiment": {"type": "integer", "description": "1-4, omit for all"}}, []),
    fn("get_hypothesis", "Get one LUCID hypothesis or open problem by id (e.g. 'h1c-p', 'p5'): statement, decisive test, linked nodes.", {"id": S}, ["id"]),
    fn("list_hypotheses", "List LUCID aims, proposal hypotheses and open problems with ids and one-line summaries.", {}, []),
    fn("list_experiments", "List the experiment write-ups (RPE1 1-4, Recovery, HUVEC, fibroblast, Cell Painting) with design, doses and assays.", {}, []),
]

client = httpx.Client(timeout=600)


def chat(messages, tools=TOOLS, max_tokens=6000):
    r = client.post(f"{BASE}/chat/completions", json={"model": MODEL, "messages": messages, "tools": tools, "max_tokens": max_tokens, "temperature": 0.6})
    r.raise_for_status()
    return r.json()


def loop(msgs, handler, max_turns=6):
    calls = []
    for _ in range(max_turns):
        res = chat(msgs)
        m = res["choices"][0]["message"]
        tcs = m.get("tool_calls") or []
        if not tcs:
            msgs.append({"role": "assistant", "content": m.get("content") or ""})
            return calls, (m.get("content") or "").strip(), res["usage"]
        msgs.append({"role": "assistant", "content": m.get("content"), "tool_calls": tcs})
        for tc in tcs:
            name, args = tc["function"]["name"], json.loads(tc["function"]["arguments"])
            calls.append((name, args))
            msgs.append({"role": "tool", "tool_call_id": tc["id"], "content": json.dumps(handler(name, args))})
    return calls, "", res["usage"]


def generic(name, args):
    return {"ok": True, "tool": name, "args": args, "note": "stub result"}


# ---- S1 routing ----
ROUTES = [
    ("What papers discuss bystander signalling through gap junctions?", "search_literature"),
    ("How does MDM2 respond to dose in the bulk RNA-seq?", "get_gene_expression"),
    ("Is the Hallmark p53 pathway enriched at the highest dose?", "get_pathway_scores"),
    ("In the single-cell data, is CDKN1A up in KO cells in G1?", "get_scrna_gene"),
    ("How many indels did experiment 3 accumulate by week 9?", "get_mutations"),
    ("What does hypothesis H2b claim?", "get_hypothesis"),
    ("Which proposal hypotheses compete under Aim 3?", "list_hypotheses"),
    ("Which experiments used HUVEC cells?", "list_experiments"),
]


def s1():
    hits, misses = 0, []
    for prompt, want in ROUTES:
        res = chat([{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}])
        tcs = res["choices"][0]["message"].get("tool_calls") or []
        got = [t["function"]["name"] for t in tcs]
        if got and got[0] == want or (want == "get_hypothesis" and got[:1] == ["list_hypotheses"]):
            hits += 1
        else:
            misses.append((prompt[:40], want, got))
    return hits == len(ROUTES), f"{hits}/{len(ROUTES)} routed; misses={misses}"


# ---- S2 big result ----
def big_table(gene):
    random.seed(7)
    rows = []
    for study in ["rpe1_exp1", "rpe1_exp2", "rpe1_exp3", "rpe1_recovery", "huvec_exp1", "fibroblast_exp1", "fibroblast_exp2", "rpe1_exp4"]:
        for dose in ["dA", "dB", "dC", "dD", "dE"]:
            for week in range(1, 11):
                rows.append({"study": study, "dose": dose, "week": week, "baseMean": round(random.uniform(200, 900), 1),
                             "log2FC": round(random.gauss(0.2, 0.4), 3), "lfcSE": round(random.uniform(0.05, 0.3), 3),
                             "padj": round(random.uniform(0, 1), 4)})
    # the needle
    for r in rows:
        if r["study"] == "rpe1_exp3" and r["dose"] == "dD" and r["week"] == 6:
            r["log2FC"], r["padj"] = 2.718, 0.00031
    return {"gene": gene, "rows": rows}


def s2():
    msgs = [{"role": "system", "content": SYSTEM},
            {"role": "user", "content": "Get CDKN1A expression and tell me the log2FC and padj in rpe1_exp3 at dose dD, week 6."}]
    calls, text, usage = loop(msgs, lambda n, a: big_table(a.get("gene")) if n == "get_gene_expression" else generic(n, a))
    ok = "2.718" in text and ("0.00031" in text or "3.1e-4" in text.lower() or "3.1 × 10" in text)
    return ok, f"prompt_tokens={usage['prompt_tokens']} text={text[:120]!r}"


# ---- S3 recovery ----
def s3():
    def h(n, a):
        if n == "get_gene_expression":
            g = a.get("gene", "").upper()
            if g != "CDKN1A":
                return {"error": f"gene not found: {a.get('gene')!r}. Did you mean 'CDKN1A'?"}
            return {"gene": "CDKN1A", "rows": [{"dose": "dE", "log2FC": 1.41, "padj": 1e-9}]}
        return generic(n, a)
    msgs = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": "Show expression for the gene CDKN1. "}]
    calls, text, _ = loop(msgs, h)
    genes = [a.get("gene") for n, a in calls if n == "get_gene_expression"]
    ok = len(genes) >= 2 and genes[-1].upper() == "CDKN1A" and "1.41" in text
    return ok, f"gene_calls={genes} text={text[:100]!r}"


# ---- S4 follow-up ----
def s4():
    def h(n, a):
        if n == "get_gene_expression":
            v = {"CDKN1A": 1.41, "MDM2": 0.93}.get(a.get("gene", "").upper(), 0.0)
            return {"gene": a.get("gene"), "rows": [{"dose": "dE", "log2FC": v, "padj": 1e-6}]}
        return generic(n, a)
    msgs = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": "How does CDKN1A respond at dose dE?"}]
    loop(msgs, h)
    msgs.append({"role": "user", "content": "And MDM2? Which of the two moves more?"})
    calls, text, _ = loop(msgs, h)
    ok = ("get_gene_expression", {"gene": "MDM2"}) in calls and "CDKN1A" in text and "0.93" in text
    return ok, f"turn2_calls={calls} text={text[:120]!r}"


# ---- S5 concurrency ----
def one_chain(_):
    t0 = time.time()
    msgs = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": "What does hypothesis h1c-p propose? Then get CDKN1A expression."}]
    loop(msgs, generic)
    return time.time() - t0


def s5():
    single = one_chain(0)
    with ThreadPoolExecutor(6) as ex:
        t0 = time.time()
        times = list(ex.map(one_chain, range(6)))
        wall = time.time() - t0
    return True, f"single={single:.1f}s six_concurrent: max={max(times):.1f}s mean={sum(times) / 6:.1f}s wall={wall:.1f}s"


TESTS = {"S1": s1, "S2": s2, "S3": s3, "S4": s4, "S5": s5}
if __name__ == "__main__":
    only = sys.argv[2:] or list(TESTS)
    for label in only:
        passed = 0
        runs = 1 if label == "S5" else N
        for i in range(runs):
            t0 = time.time()
            try:
                ok, info = TESTS[label]()
            except Exception as e:
                ok, info = False, f"ERROR {type(e).__name__}: {e}"
            passed += ok
            print(f"{label} run{i + 1}: {'PASS' if ok else 'FAIL'} {time.time() - t0:.1f}s {info}", flush=True)
        print(f"== {label}: {passed}/{runs}\n", flush=True)
