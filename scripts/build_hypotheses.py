"""Build the app's hypothesis network from the open-problems graph.

Reads ../lucid-open-problems-graph/graph_data.json (the single source; do not
hand-edit the output) and writes frontend/public/hypotheses.json with the aims,
proposal hypotheses, mechanistic hypotheses, granular hypotheses and open
problems, and the edges between them.

It also checks every hypothesis id the site references by hand: the
`hypotheses` lists of the experiments in frontend/public/experiments.json
(built from the registry by scripts/build_experiments.mjs; run that first) and
the entries in frontend/src/experiments/hypothesis-pins.json. Any id missing
from the graph fails the build.

Usage:
    python scripts/build_hypotheses.py [--source PATH] [--out PATH] [--check]

--check validates and compares against the existing output without writing.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
DEFAULT_SOURCE = REPO.parent / "lucid-open-problems-graph" / "graph_data.json"
DEFAULT_OUT = REPO / "frontend" / "public" / "hypotheses.json"
EXPERIMENTS = REPO / "frontend" / "public" / "experiments.json"
PINS = REPO / "frontend" / "src" / "experiments" / "hypothesis-pins.json"

NODE_TYPES = ("aim", "phyp", "hyp", "ghyp", "orq")
EDGE_TYPES = (
    "has_hypothesis",   # aim -> phyp
    "maps_to",          # phyp -> hyp | orq
    "classifies",       # phyp -> ghyp
    "operationalizes",  # aim -> orq
    "proposes",         # orq -> hyp
    "stack",            # orq -> orq
    "meta",             # orq -> orq
)
# Counts the hypotheses pages are designed around. A change here is worth a look
# at the layout, so it fails loudly instead of rendering something unexpected.
EXPECTED = {"aim": 3, "phyp": 13}


class BuildError(Exception):
    pass


def trim_node(n: dict) -> dict:
    out = {
        "id": n["id"],
        "type": n["type"],
        "label": n["label"],
        "tag": n.get("tag"),
        "layer": n.get("layer"),
        "link": n.get("link"),
    }
    if n["type"] == "ghyp":
        # The blurb and detail of a granular hypothesis are generated boilerplate;
        # the classification fields carry the content.
        out["confidence"] = n.get("classification_confidence")
        out["rationale"] = n.get("classification_rationale")
        out["occurrences"] = n.get("occurrences")
    else:
        out["blurb"] = n.get("blurb") or ""
        out["detail"] = list(n.get("detail") or [])
    return out


def build(source: Path) -> dict:
    data = json.loads(source.read_text())
    nodes = [trim_node(n) for n in data["nodes"] if n["type"] in NODE_TYPES]
    ids = {n["id"] for n in nodes}
    edges = [
        {"source": e["source"], "target": e["target"], "type": e["type"], "label": e.get("label")}
        for e in data["edges"]
        if e["type"] in EDGE_TYPES and e["source"] in ids and e["target"] in ids
    ]

    counts = Counter(n["type"] for n in nodes)
    for t, want in EXPECTED.items():
        if counts[t] != want:
            raise BuildError(f"expected {want} nodes of type {t!r}, found {counts[t]}")

    # Every proposal hypothesis needs exactly one aim, or it has no place on the map.
    aim_of = Counter(e["target"] for e in edges if e["type"] == "has_hypothesis")
    for n in nodes:
        if n["type"] == "phyp" and aim_of[n["id"]] != 1:
            raise BuildError(f"proposal hypothesis {n['id']} has {aim_of[n['id']]} aims, expected 1")

    return {
        "source": str(source.name),
        "counts": dict(sorted(counts.items())),
        "nodes": nodes,
        "edges": edges,
    }


def referenced_ids() -> list[tuple[str, str]]:
    """(id, where) for every hypothesis id the site references by hand."""
    refs: list[tuple[str, str]] = []
    if not EXPERIMENTS.exists():
        raise BuildError(
            f"{EXPERIMENTS.name} not found; "
            "run node scripts/build_experiments.mjs first"
        )
    for e in json.loads(EXPERIMENTS.read_text())["experiments"]:
        for hid in e.get("hypotheses") or []:
            refs.append((hid, f"{EXPERIMENTS.name}: {e['slug']}"))
    if PINS.exists():
        pins = json.loads(PINS.read_text())
        if not isinstance(pins, list):
            raise BuildError(f"{PINS.name} must be a JSON array")
        for i, pin in enumerate(pins):
            hid = pin.get("hypothesis") if isinstance(pin, dict) else None
            if not hid:
                raise BuildError(f"{PINS.name}[{i}] has no 'hypothesis' field")
            refs.append((hid, f"{PINS.name}[{i}]"))
    return refs


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    ap.add_argument("--check", action="store_true", help="validate only; fail if the output is stale")
    args = ap.parse_args()

    try:
        graph = build(args.source)
        ids = {n["id"] for n in graph["nodes"]}
        missing = [(hid, where) for hid, where in referenced_ids() if hid not in ids]
        if missing:
            lines = "\n".join(f"  {hid!r} ({where})" for hid, where in missing)
            raise BuildError(f"hypothesis ids not found in {args.source.name}:\n{lines}")
    except BuildError as e:
        print(f"build_hypotheses: {e}", file=sys.stderr)
        return 1

    text = json.dumps(graph, ensure_ascii=False, separators=(",", ":")) + "\n"
    if args.check:
        current = args.out.read_text() if args.out.exists() else ""
        if current != text:
            print(f"build_hypotheses: {args.out} is stale; rerun without --check", file=sys.stderr)
            return 1
        print("build_hypotheses: ok")
        return 0

    args.out.write_text(text)
    print(f"build_hypotheses: wrote {args.out} ({len(graph['nodes'])} nodes, {len(graph['edges'])} edges, {graph['counts']})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
