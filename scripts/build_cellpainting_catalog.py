#!/usr/bin/env python3
"""Build the Cell Painting annotation catalog.

Reads per_cell.csv from the Cell Painting results directory, keeps plate 3
H2AX antibody wells with exclude_from_summary = 0 whose crop and nucleus
mask exist, and replaces the nuclei table. Annotation rows are kept.

The crops and the CSV stay where they are. This script does not copy them
and does not change the stored PanNuclear column.

Usage:
    cd lucid-rag-app-dev
    uv run python scripts/build_cellpainting_catalog.py
"""

from __future__ import annotations

import csv
import logging
import os
import sys
from collections import Counter
from typing import TYPE_CHECKING

from lucid_rag.app.cellpainting import CatalogNucleus, catalog_record, replace_nuclei
from lucid_rag.app.config import get_settings

if TYPE_CHECKING:
    from pathlib import Path

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)-8s %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger(__name__)


def load_catalog(results_dir: Path) -> list[CatalogNucleus]:
    csv_path = results_dir / "per_cell.csv"
    crops_dir = results_dir / "crops"
    masks_dir = results_dir / "masks"
    if not csv_path.is_file():
        raise FileNotFoundError(csv_path)
    if not crops_dir.is_dir() or not masks_dir.is_dir():
        raise FileNotFoundError(results_dir)
    crop_names = set(os.listdir(crops_dir))
    mask_names = set(os.listdir(masks_dir))
    found: list[CatalogNucleus] = []
    seen = 0
    with csv_path.open(newline="") as handle:
        for row in csv.DictReader(handle):
            seen += 1
            item = catalog_record(row, crop_names, mask_names)
            if item is not None:
                found.append(item)
            if seen % 20000 == 0:
                log.info("Scanned %s rows, kept %s", seen, len(found))
    found.sort(key=lambda item: item.cell_id)
    log.info("Scanned %s rows, kept %s", seen, len(found))
    return found


def main() -> None:
    settings = get_settings()
    results_dir = settings.cellpainting_results_dir_abs
    db_path = settings.cellpainting_db_path_abs
    log.info("Reading %s", results_dir)
    try:
        rows = load_catalog(results_dir)
    except FileNotFoundError as exc:
        log.error("Cell Painting results not found: %s", exc)
        sys.exit(1)
    count = replace_nuclei(db_path, rows)
    dilutions = Counter(row.dilution for row in rows)
    compounds = Counter(row.compound for row in rows)
    log.info("Wrote %s nuclei to %s", count, db_path)
    log.info("Dilutions: %s", dict(sorted(dilutions.items())))
    log.info("Compounds: %s", dict(sorted(compounds.items())))


if __name__ == "__main__":
    main()
