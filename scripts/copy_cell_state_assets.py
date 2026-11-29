#!/usr/bin/env python3
"""Copy the week-9 cell-state figures and download tables into the app.

The Experiment 4 "Cell states" page (frontend/src/experiments/posts/
rpe1-exp4-cdkn1a/cell-states.md) reads PNGs and CSVs from
frontend/public/single-cell/cell-states/. They are built in the analysis
folder by make_cell_state_web_assets.py into results_g1_states/web/. The
pathway schematic, fig1_pathway.svg, is written by hand and lives only in
the app, so this script copies files in and never deletes any.

Kept apart from build_scrna_db.py, which rebuilds the SQLite database.

Usage: python scripts/copy_cell_state_assets.py
"""

from __future__ import annotations

import shutil
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
SOURCE = Path("/home/ac.cucinell/LUCID/SingleCellRNASeqAnalysis_RPE12026/results_g1_states/web")
DEST = REPO_ROOT / "frontend" / "public" / "single-cell" / "cell-states"
EXPECTED_FIGURES = 7


def main() -> None:
    if not SOURCE.is_dir():
        sys.exit(f"Source folder not found: {SOURCE}. Run make_cell_state_web_assets.py first.")
    figures = sorted(SOURCE.glob("fig*.png"))
    if len(figures) != EXPECTED_FIGURES:
        sys.exit(f"Expected {EXPECTED_FIGURES} figures in {SOURCE}, found {len(figures)}")
    DEST.mkdir(parents=True, exist_ok=True)
    for src in figures + sorted(SOURCE.glob("*.csv")):
        shutil.copy2(src, DEST / src.name)
        print(f"copied {src.name}")


if __name__ == "__main__":
    main()
