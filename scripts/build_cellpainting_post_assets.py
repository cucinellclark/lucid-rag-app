#!/usr/bin/env python3
"""Render a representative image set for a Cell Painting experiment post.

The post shows a few hundred images, not every crop. This script picks
them from per_cell.csv and writes small WebP files plus a manifest into
frontend/public/cellpainting/<experiment>/, so they ship with the frontend
build. Each experiment gets its own folder:

    frontend/public/cellpainting/<experiment>/
        manifest.json
        nuclei/<cell_id>_<channel>.webp
        fields/<plate>_<well>_f<field>.webp

Nuclei: for every plate, antibody dilution, and treatment, the nuclei
closest to the 10th, 50th, 75th, and 90th percentile of the plate's marker
mean-over-background (H2AX on P1 and P3, 53BP1 on P2). Nuclear-stain-only
wells add one 0 uM group per plate as the no-antibody control. Only nuclei
with exclude_from_summary = 0 and qc_outlier = 0 are eligible, and a
nucleus whose crop runs off the field edge is passed over for the next one
in rank. Selection is by rank, not by eye. Tiles are the central 96 px of
the crop, enlarged 2x.

Each marker channel is drawn with one white point per plate: 8 times the
median background of that channel on that plate. Brightness is comparable
across doses and dilutions on a plate.

Fields: the pipeline's overlay PNG (Hoechst, cyan nucleus outline, orange
H2AX foci, magenta 53BP1 foci) for 0 uM, 1 uM, and 100 uM etoposide at
each dilution. The site whose nucleus count is closest to the median for
that condition is used.

Wells: one row per well from well_summary_raw.csv (well medians of the
per-nucleus values, and means for the pan-nuclear and positive fractions),
for the dose chart.

Usage:
    cd lucid-rag-app-dev
    uv run python scripts/build_cellpainting_post_assets.py
    uv run python scripts/build_cellpainting_post_assets.py \\
        --experiment <id> --results-dir <path>
"""

from __future__ import annotations

import argparse
import csv
import json
import logging
import math
import re
import shutil
import sys
from collections import defaultdict
from datetime import UTC, datetime
from pathlib import Path
from statistics import median

import numpy as np
from PIL import Image

from lucid_rag.app.cellpainting import (
    CHANNEL_INDEX,
    OUTLINE_RGB,
    WHITE_POINT_FACTOR,
    nucleus_edge,
    read_tiff_page,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)-8s %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger(__name__)

REPO_ROOT = Path(__file__).resolve().parent.parent
PUBLIC_ROOT = REPO_ROOT / "frontend" / "public" / "cellpainting"

DEFAULT_EXPERIMENT = "2026-09-dose-plates"
DEFAULT_RESULTS_DIR = Path(
    "/nfs/ml_lab/projects/ml_lab/LUCID/CellPainting/analysis/results_doseplates_v1"
)

PERCENTILES = (10, 50, 75, 90)
CONDITIONS = (
    "Neg C 0uM",
    "0.1% DMSO",
    "1.5% DMSO",
    "0.1uM E",
    "1uM E",
    "10uM E",
    "50uM E",
    "100uM E",
)
FIELD_CONDITIONS = ("Neg C 0uM", "1uM E", "100uM E")
CONTROL_STAIN = "NucStainOnly"
CONTROL_DILUTION = "none"

# Channels drawn on each plate, and the one used to rank nuclei.
PLATE_CHANNELS = {"P1": ("h2ax",), "P2": ("53bp1",), "P3": ("h2ax", "53bp1")}
RANK_CHANNEL = {"P1": "h2ax", "P2": "53bp1", "P3": "h2ax"}
COLUMN = {"h2ax": "H2AX", "53bp1": "53BP1"}

# Nucleus tiles: the central part of the 160 px crop, enlarged so foci show.
TILE_CROP_PX = 96
TILE_SCALE = 2
FIELD_WIDTH_PX = 720
WEBP_QUALITY = 82

_DILUTION = re.compile(r"1:(\d+)")


def dilution_of(stain: str) -> str | None:
    if stain == CONTROL_STAIN:
        return CONTROL_DILUTION
    match = _DILUTION.search(stain)
    return f"1:{match.group(1)}" if match else None


def as_float(value: str) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def as_int(value: str) -> int | None:
    number = as_float(value)
    return None if number is None else int(round(number))


def background(row: dict[str, str], channel: str) -> float | None:
    mean = as_float(row.get(f"Damage_{COLUMN[channel]}_MeanIntensity", ""))
    ratio = as_float(row.get(f"Damage_{COLUMN[channel]}_MeanOverBackground", ""))
    if mean is None or not ratio:
        return None
    return mean / ratio


def load_rows(results_dir: Path) -> list[dict[str, str]]:
    keep = {
        "cell_id", "plate_id", "well_rc", "well_name", "field", "plane",
        "stain", "treatment_label", "exclude_from_summary", "qc_outlier",
        "qc_image_fail",
    }
    for name in COLUMN.values():
        keep |= {
            f"Damage_{name}_MeanIntensity",
            f"Damage_{name}_MeanOverBackground",
            f"Damage_{name}_FociCount",
        }
    rows: list[dict[str, str]] = []
    with (results_dir / "per_cell.csv").open(newline="") as handle:
        for row in csv.DictReader(handle):
            rows.append({key: row.get(key, "") for key in keep})
    log.info("Read %s nuclei", len(rows))
    return rows


def white_points(rows: list[dict[str, str]]) -> dict[str, dict[str, float]]:
    """8 x the median background per plate and channel, antibody wells only."""
    levels: dict[tuple[str, str], list[float]] = defaultdict(list)
    for row in rows:
        plate = row["plate_id"]
        if row["stain"] == CONTROL_STAIN:
            continue
        for channel in PLATE_CHANNELS.get(plate, ()):
            level = background(row, channel)
            if level is not None:
                levels[(plate, channel)].append(level)
    points: dict[str, dict[str, float]] = defaultdict(dict)
    for (plate, channel), values in sorted(levels.items()):
        points[plate][channel] = round(WHITE_POINT_FACTOR * median(values), 1)
    return dict(points)


def eligible(row: dict[str, str], results_dir: Path) -> bool:
    if row["exclude_from_summary"] != "0" or row["qc_outlier"] != "0":
        return False
    cell_id = row["cell_id"]
    return (results_dir / "crops" / f"{cell_id}.tif").is_file() and (
        results_dir / "masks" / f"{cell_id}_nucleus.tif"
    ).is_file()


def group_key(row: dict[str, str]) -> tuple[str, str, str] | None:
    plate = row["plate_id"]
    dilution = dilution_of(row["stain"])
    condition = row["treatment_label"]
    if plate not in PLATE_CHANNELS or dilution is None or condition not in CONDITIONS:
        return None
    if dilution == CONTROL_DILUTION and condition != "Neg C 0uM":
        return None
    return plate, dilution, condition


def inside_field(results_dir: Path, cell_id: str) -> bool:
    """False when the crop is zero-padded because the nucleus sits at a field edge."""
    hoechst = np.asarray(read_tiff_page(results_dir / "crops" / f"{cell_id}.tif", 0))
    return not any(
        np.all(edge == 0)
        for edge in (hoechst[0], hoechst[-1], hoechst[:, 0], hoechst[:, -1])
    )


def pick_by_percentile(
    members: list[dict[str, str]], channel: str, results_dir: Path
) -> list[tuple[int, dict[str, str]]]:
    """Nucleus nearest each percentile of the ranking marker, without repeats."""
    feature = f"Damage_{COLUMN[channel]}_MeanOverBackground"
    scored = [(as_float(row[feature]), row["cell_id"], row) for row in members]
    ranked = sorted(
        ((value, cell_id, row) for value, cell_id, row in scored if value is not None),
        key=lambda item: (item[0], item[1]),
    )
    picks: list[tuple[int, dict[str, str]]] = []
    used: set[int] = set()
    for percentile in PERCENTILES:
        if not ranked:
            break
        target = round(percentile / 100 * (len(ranked) - 1))
        for offset in range(len(ranked)):
            for index in (target - offset, target + offset):
                if 0 <= index < len(ranked) and index not in used:
                    used.add(index)
                    if not inside_field(results_dir, ranked[index][1]):
                        continue
                    picks.append((percentile, ranked[index][2]))
                    break
            else:
                continue
            break
    return picks


def render_nucleus(
    results_dir: Path, cell_id: str, channel: str, white: float, destination: Path
) -> None:
    image = read_tiff_page(results_dir / "crops" / f"{cell_id}.tif", CHANNEL_INDEX[channel])
    mask = read_tiff_page(results_dir / "masks" / f"{cell_id}_nucleus.tif", 0)
    scaled = np.clip(np.asarray(image, dtype=np.float64) / white, 0.0, 1.0)
    gray = np.rint(scaled * 255.0).astype(np.uint8)
    rgb = np.stack((gray, gray, gray), axis=-1)
    rgb[nucleus_edge(mask)] = OUTLINE_RGB
    start = (rgb.shape[0] - TILE_CROP_PX) // 2
    tile = rgb[start : start + TILE_CROP_PX, start : start + TILE_CROP_PX]
    size = TILE_CROP_PX * TILE_SCALE
    Image.fromarray(tile, mode="RGB").resize((size, size), Image.Resampling.NEAREST).save(
        destination, format="WEBP", quality=WEBP_QUALITY
    )


def build_nuclei(
    rows: list[dict[str, str]],
    results_dir: Path,
    out_dir: Path,
    points: dict[str, dict[str, float]],
) -> list[dict[str, object]]:
    groups: dict[tuple[str, str, str], list[dict[str, str]]] = defaultdict(list)
    for row in rows:
        key = group_key(row)
        if key is not None and eligible(row, results_dir):
            groups[key].append(row)
    nuclei_dir = out_dir / "nuclei"
    nuclei_dir.mkdir(parents=True, exist_ok=True)
    entries: list[dict[str, object]] = []
    for (plate, dilution, condition), members in sorted(groups.items()):
        for percentile, row in pick_by_percentile(members, RANK_CHANNEL[plate], results_dir):
            cell_id = row["cell_id"]
            images: dict[str, str] = {}
            measures: dict[str, dict[str, float | int | None]] = {}
            for channel in PLATE_CHANNELS[plate]:
                name = f"{cell_id}_{channel}.webp"
                render_nucleus(
                    results_dir, cell_id, channel, points[plate][channel], nuclei_dir / name
                )
                images[channel] = f"nuclei/{name}"
                measures[channel] = {
                    "foci": as_int(row[f"Damage_{COLUMN[channel]}_FociCount"]),
                    "mean_over_background": as_float(
                        row[f"Damage_{COLUMN[channel]}_MeanOverBackground"]
                    ),
                }
            entries.append(
                {
                    "cell_id": cell_id,
                    "plate": plate,
                    "well": row["well_name"],
                    "field": as_int(row["field"]),
                    "dilution": dilution,
                    "condition": condition,
                    "percentile": percentile,
                    "group_size": len(members),
                    "images": images,
                    "measures": measures,
                }
            )
        log.info("%s %s %s: %s eligible", plate, dilution, condition, len(members))
    return entries


def build_fields(
    rows: list[dict[str, str]], results_dir: Path, out_dir: Path
) -> list[dict[str, object]]:
    sites: dict[tuple[str, str, str], dict[tuple[str, str, int, int], int]] = defaultdict(
        lambda: defaultdict(int)
    )
    for row in rows:
        key = group_key(row)
        if key is None or key[2] not in FIELD_CONDITIONS or key[1] == CONTROL_DILUTION:
            continue
        if row["qc_image_fail"] != "0":
            continue
        site = (row["well_rc"], row["well_name"], as_int(row["field"]) or 0, as_int(row["plane"]) or 0)
        sites[key][site] += 1
    fields_dir = out_dir / "fields"
    fields_dir.mkdir(parents=True, exist_ok=True)
    entries: list[dict[str, object]] = []
    for (plate, dilution, condition), counts in sorted(sites.items()):
        middle = median(counts.values())
        (well_rc, well_name, field, plane), count = min(
            counts.items(), key=lambda item: (abs(item[1] - middle), item[0])
        )
        source = results_dir / "overlays" / f"{plate}_{well_rc}_f{field:02d}_p{plane:02d}.png"
        if not source.is_file():
            log.warning("Missing overlay %s", source)
            continue
        name = f"{plate}_{well_name}_f{field:02d}.webp"
        with Image.open(source) as image:
            rgb = image.convert("RGB")
            height = round(rgb.height * FIELD_WIDTH_PX / rgb.width)
            rgb.resize((FIELD_WIDTH_PX, height), Image.Resampling.LANCZOS).save(
                fields_dir / name, format="WEBP", quality=WEBP_QUALITY
            )
        entries.append(
            {
                "plate": plate,
                "well": well_name,
                "field": field,
                "dilution": dilution,
                "condition": condition,
                "nuclei": count,
                "image": f"fields/{name}",
            }
        )
    log.info("Wrote %s fields", len(entries))
    return entries


def build_wells(results_dir: Path) -> list[dict[str, object]]:
    entries: list[dict[str, object]] = []
    with (results_dir / "well_summary_raw.csv").open(newline="") as handle:
        for row in csv.DictReader(handle):
            plate = row["plate_id"]
            dilution = dilution_of(row["stain"])
            if plate not in PLATE_CHANNELS or dilution is None:
                continue
            measures: dict[str, dict[str, float | None]] = {}
            for channel in PLATE_CHANNELS[plate]:
                name = COLUMN[channel]
                measures[channel] = {
                    "foci": as_float(row.get(f"Damage_{name}_FociCount", "")),
                    "pan_nuclear": as_float(row.get(f"Damage_{name}_PanNuclear", "")),
                    "mean_over_background": as_float(
                        row.get(f"Damage_{name}_MeanOverBackground", "")
                    ),
                }
            entries.append(
                {
                    "plate": plate,
                    "well": row["well_name"],
                    "dilution": dilution,
                    "condition": row["treatment_label"],
                    "n_cells": as_int(row.get("n_cells", "")),
                    "measures": measures,
                    "jaccard": as_float(row.get("Damage_H2AX_53BP1_Jaccard", "")),
                }
            )
    log.info("Read %s wells", len(entries))
    return entries


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--experiment", default=DEFAULT_EXPERIMENT)
    parser.add_argument("--results-dir", type=Path, default=DEFAULT_RESULTS_DIR)
    args = parser.parse_args()

    results_dir: Path = args.results_dir
    if not (results_dir / "per_cell.csv").is_file():
        log.error("No per_cell.csv in %s", results_dir)
        return 1
    out_dir = PUBLIC_ROOT / args.experiment
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True)

    rows = load_rows(results_dir)
    points = white_points(rows)
    nuclei = build_nuclei(rows, results_dir, out_dir, points)
    fields = build_fields(rows, results_dir, out_dir)
    wells = build_wells(results_dir)

    manifest = {
        "experiment": args.experiment,
        "source": str(results_dir),
        "generated": datetime.now(UTC).isoformat(timespec="seconds"),
        "percentiles": list(PERCENTILES),
        "rank_channel": RANK_CHANNEL,
        "plate_channels": {plate: list(channels) for plate, channels in PLATE_CHANNELS.items()},
        "white_points": points,
        "tile_px": TILE_CROP_PX * TILE_SCALE,
        "conditions": list(CONDITIONS),
        "nuclei": nuclei,
        "fields": fields,
        "wells": wells,
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=1))
    size = sum(path.stat().st_size for path in out_dir.rglob("*") if path.is_file())
    log.info("Wrote %s nuclei, %s fields, %.1f MB to %s", len(nuclei), len(fields), size / 1e6, out_dir)
    return 0


if __name__ == "__main__":
    sys.exit(main())
