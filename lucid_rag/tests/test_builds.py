"""The committed build outputs match their sources (the builds' --check modes)."""

from __future__ import annotations

import shutil
import subprocess
import sys

import pytest

from lucid_rag.app.config import REPO_ROOT

HYPOTHESIS_SOURCE = REPO_ROOT.parent / "lucid-open-problems-graph" / "graph_data.json"
ROLLDOWN = REPO_ROOT / "frontend" / "node_modules" / "rolldown"


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
@pytest.mark.skipif(not ROLLDOWN.exists(), reason="frontend node_modules not installed")
def test_experiments_json_is_current() -> None:
    r = subprocess.run(
        ["node", "scripts/build_experiments.mjs", "--check"],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
    )
    assert r.returncode == 0, r.stderr


@pytest.mark.skipif(
    not HYPOTHESIS_SOURCE.exists(), reason="open-problems graph not found"
)
def test_hypotheses_json_is_current() -> None:
    r = subprocess.run(
        [sys.executable, "scripts/build_hypotheses.py", "--check"],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
    )
    assert r.returncode == 0, r.stderr
