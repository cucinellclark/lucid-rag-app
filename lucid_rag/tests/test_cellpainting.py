"""Cell Painting cohort filter, labels, and preview PNGs.

These tests use a temporary database and synthetic TIFFs. They do not read
the NFS results.
"""

from __future__ import annotations

import asyncio
import io
import sqlite3
from typing import TYPE_CHECKING

import numpy as np
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image

from lucid_rag.app import cellpainting
from lucid_rag.app.cellpainting import (
    CatalogNucleus,
    catalog_record,
    dilution_from_stain,
    include_in_cohort,
    initialize_database,
    replace_nuclei,
)
from lucid_rag.app.config import get_settings
from lucid_rag.app.main import app as main_app

if TYPE_CHECKING:
    from collections.abc import Iterator
    from pathlib import Path

CELL_ID = "P3_r01c01_f01_p03_n0001"
KEPT = {
    "plate_id": "P3",
    "stain": "H2Ax 488 53BP1 641 1:50",
    "exclude_from_summary": "0",
    "cell_id": CELL_ID,
    "well_name": "A01",
    "compound": "DMSO",
    "concentration": "0",
    "Damage_H2AX_MeanIntensity": "100",
    "Damage_H2AX_MeanOverBackground": "2",
    "Damage_53BP1_MeanIntensity": "40",
    "Damage_53BP1_MeanOverBackground": "1",
}


class Env:
    def __init__(
        self,
        client: TestClient,
        results: Path,
        db_path: Path,
        cache: Path,
    ) -> None:
        self.client = client
        self.results = results
        self.db_path = db_path
        self.cache = cache


def _names() -> tuple[set[str], set[str]]:
    return {f"{CELL_ID}.tif"}, {f"{CELL_ID}_nucleus.tif"}


def test_cohort_filter_keeps_plate3_h2ax() -> None:
    assert include_in_cohort(KEPT)
    plate1 = dict(KEPT, plate_id="P1", stain="H2Ax 488 1:50")
    assert not include_in_cohort(plate1)
    nuclear = dict(KEPT, stain="NucStainOnly")
    assert not include_in_cohort(nuclear)
    excluded = dict(KEPT, exclude_from_summary="1")
    assert not include_in_cohort(excluded)

    assert dilution_from_stain("H2Ax 488 53BP1 641 1:500") == "1:500"
    assert dilution_from_stain("H2Ax 488 53BP1 641 1:100") == "1:100"
    assert dilution_from_stain("H2Ax 488 53BP1 641 1:50") == "1:50"

    crops, masks = _names()
    kept = catalog_record(KEPT, crops, masks)
    assert kept is not None
    assert kept.dilution == "1:50"
    assert kept.cell_id == CELL_ID
    assert catalog_record(plate1, crops, masks) is None
    assert catalog_record(nuclear, crops, masks) is None
    assert catalog_record(KEPT, set(), masks) is None
    assert catalog_record(KEPT, crops, set()) is None

    row_500 = dict(KEPT, stain="H2Ax 488 53BP1 641 1:500")
    parsed = catalog_record(row_500, crops, masks)
    assert parsed is not None
    assert parsed.dilution == "1:500"


def test_rebuild_keeps_annotations(tmp_path: Path) -> None:
    db_path = tmp_path / "cellpainting_annotations.db"
    crops, masks = _names()
    row = catalog_record(KEPT, crops, masks)
    assert row is not None
    replace_nuclei(db_path, [row])
    conn = sqlite3.connect(db_path)
    conn.execute(
        "INSERT INTO annotations (cell_id, label, updated_at) VALUES (?, ?, ?)",
        (CELL_ID, "punctate", "2026-10-16T00:00:00+00:00"),
    )
    conn.commit()
    conn.close()

    replace_nuclei(db_path, [row])
    conn = sqlite3.connect(db_path)
    saved = conn.execute("SELECT cell_id, label FROM annotations").fetchall()
    nuclei = conn.execute("SELECT COUNT(*) FROM nuclei").fetchone()
    conn.close()
    assert saved == [(CELL_ID, "punctate")]
    assert nuclei == (1,)


def _insert(db_path: Path, row: CatalogNucleus) -> None:
    conn = sqlite3.connect(db_path)
    conn.execute(cellpainting.INSERT_NUCLEUS, row)
    conn.commit()
    conn.close()


def _catalog_row(
    cell_id: str,
    *,
    dilution: str = "1:50",
    compound: str = "DMSO",
    concentration: float = 0.0,
) -> CatalogNucleus:
    return CatalogNucleus(
        cell_id,
        "A01",
        f"H2Ax 488 53BP1 641 {dilution}",
        dilution,
        compound,
        concentration,
        100.0,
        2.0,
        40.0,
        1.0,
    )


@pytest.fixture
def env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Env]:
    db_path = tmp_path / "cellpainting_annotations.db"
    results = tmp_path / "results"
    (results / "crops").mkdir(parents=True)
    (results / "masks").mkdir(parents=True)
    cache = tmp_path / "cache"
    initialize_database(db_path)
    monkeypatch.setenv("CELLPAINTING_DB_PATH", str(db_path))
    monkeypatch.setenv("CELLPAINTING_RESULTS_DIR", str(results))
    get_settings.cache_clear()
    cellpainting._db = None
    monkeypatch.setattr(cellpainting, "cache_dir", lambda: cache)

    app = FastAPI()
    app.include_router(cellpainting.router)
    with TestClient(app) as client:
        yield Env(client, results, db_path, cache)
    cellpainting._db = None
    get_settings.cache_clear()


def test_put_accepts_only_the_three_labels(env: Env) -> None:
    _insert(env.db_path, _catalog_row(CELL_ID))
    url = f"/api/cellpainting/nuclei/{CELL_ID}/annotation"
    for bad in ("pan", "PAN-NUCLEAR", "positive", ""):
        response = env.client.put(url, json={"label": bad})
        assert response.status_code == 400
    missing = env.client.put(
        "/api/cellpainting/nuclei/P3_missing/annotation",
        json={"label": "unsure"},
    )
    assert missing.status_code == 404
    conn = sqlite3.connect(env.db_path)
    assert conn.execute("SELECT COUNT(*) FROM annotations").fetchone() == (0,)
    conn.close()

    for label in ("pan-nuclear", "punctate", "unsure"):
        response = env.client.put(url, json={"label": label})
        assert response.status_code == 200
        assert response.json()["label"] == label


def test_second_put_updates_the_same_row(env: Env) -> None:
    _insert(env.db_path, _catalog_row(CELL_ID))
    url = f"/api/cellpainting/nuclei/{CELL_ID}/annotation"
    first = env.client.put(url, json={"label": "pan-nuclear"})
    second = env.client.put(url, json={"label": "punctate"})
    assert first.status_code == 200
    assert second.status_code == 200
    conn = sqlite3.connect(env.db_path)
    rows = conn.execute("SELECT label FROM annotations").fetchall()
    conn.close()
    assert rows == [("punctate",)]


def _scaled_gray(value: float, mean: float, mean_over_background: float) -> int:
    white = 8.0 * (mean / mean_over_background)
    scaled = float(np.clip(value / white, 0.0, 1.0) * 255.0)
    return int(np.rint(scaled))


def _write_crop(path: Path, pages: list[np.ndarray]) -> None:
    frames = [Image.fromarray(page.astype(np.float32), mode="F") for page in pages]
    frames[0].save(path, format="TIFF", save_all=True, append_images=frames[1:])


def test_image_endpoint_returns_png_and_404(env: Env) -> None:
    _insert(env.db_path, _catalog_row(CELL_ID))
    pages = [np.zeros((7, 7), dtype=np.float32) for _ in range(6)]
    pages[1][3, 3] = 100
    pages[1][0, 0] = 5000
    pages[5][3, 3] = 80
    mask = np.zeros((7, 7), dtype=np.uint8)
    mask[1:6, 1:6] = 1
    _write_crop(env.results / "crops" / f"{CELL_ID}.tif", pages)
    mask_path = env.results / "masks" / f"{CELL_ID}_nucleus.tif"
    Image.fromarray(mask, mode="L").save(mask_path)

    unknown = env.client.get("/api/cellpainting/nuclei/P3_missing/image?channel=h2ax")
    assert unknown.status_code == 404

    h2ax = env.client.get(f"/api/cellpainting/nuclei/{CELL_ID}/image?channel=h2ax")
    assert h2ax.status_code == 200
    assert h2ax.headers["content-type"].startswith("image/png")
    assert h2ax.content.startswith(b"\x89PNG")
    h2ax_rgb = np.array(Image.open(io.BytesIO(h2ax.content)))
    # White is 8x background, not the crop max of 5000. 100/5000*255 would be 5.
    assert _scaled_gray(100, 100, 2) == 64
    assert tuple(int(v) for v in h2ax_rgb[3, 3]) == (64, 64, 64)
    assert tuple(int(v) for v in h2ax_rgb[1, 1]) == (40, 220, 255)
    assert (env.cache / f"{CELL_ID}_h2ax.png").is_file()

    bp1 = env.client.get(f"/api/cellpainting/nuclei/{CELL_ID}/image?channel=53bp1")
    assert bp1.status_code == 200
    assert bp1.headers["content-type"].startswith("image/png")
    bp1_rgb = np.array(Image.open(io.BytesIO(bp1.content)))
    assert tuple(int(v) for v in bp1_rgb[3, 3]) == (_scaled_gray(80, 40, 1),) * 3

    cached = env.client.get(f"/api/cellpainting/nuclei/{CELL_ID}/image?channel=h2ax")
    assert cached.status_code == 200
    assert cached.content == h2ax.content


def test_queue_is_sorted_and_skips_labeled(env: Env) -> None:
    _insert(env.db_path, _catalog_row("P3_b", dilution="1:100", compound="Etoposide"))
    _insert(env.db_path, _catalog_row("P3_a", dilution="1:50", compound="DMSO"))
    _insert(
        env.db_path,
        _catalog_row("P3_c", dilution="1:50", compound="Etoposide", concentration=10),
    )
    saved = env.client.put(
        "/api/cellpainting/nuclei/P3_a/annotation",
        json={"label": "punctate"},
    )
    assert saved.status_code == 200

    unlabeled = env.client.get("/api/cellpainting/queue")
    assert unlabeled.status_code == 200
    body = unlabeled.json()
    assert body["cell_ids"] == ["P3_b"]
    assert body["total"] == 2
    assert body["labeled"] == 1
    assert body["unlabeled"] == 2

    second = env.client.get("/api/cellpainting/queue?offset=1")
    assert second.json()["cell_ids"] == ["P3_c"]

    etoposide = env.client.get("/api/cellpainting/queue?compound=etoposide&status=any")
    assert etoposide.json()["cell_ids"] == ["P3_b"]
    assert etoposide.json()["total"] == 2

    dilution = env.client.get("/api/cellpainting/queue?dilution=1:50&status=unlabeled")
    assert dilution.json()["cell_ids"] == ["P3_c"]
    assert dilution.json()["total"] == 1


def test_queue_min_h2ax_keeps_nuclei_at_or_above_the_cutoff(env: Env) -> None:
    _insert(env.db_path, _catalog_row("P3_dim")._replace(h2ax_mean_over_bg=1.2))
    _insert(env.db_path, _catalog_row("P3_edge")._replace(h2ax_mean_over_bg=3.0))
    _insert(env.db_path, _catalog_row("P3_bright")._replace(h2ax_mean_over_bg=8.0))

    kept = env.client.get("/api/cellpainting/queue?status=any&min_h2ax=3&limit=20")
    assert kept.status_code == 200
    assert kept.json()["cell_ids"] == ["P3_bright", "P3_edge"]
    assert kept.json()["total"] == 2

    everyone = env.client.get("/api/cellpainting/queue?status=any&limit=20")
    assert everyone.json()["total"] == 3


def _route_paths(route: object) -> list[str]:
    original = getattr(route, "original_router", None)
    if original is None:
        path = getattr(route, "path", "")
        return [path] if isinstance(path, str) and path else []
    # Included routers already store the full path on each child route.
    return [
        str(getattr(child, "path", ""))
        for child in getattr(original, "routes", [])
    ]


def test_router_is_registered_before_the_spa_catch_all() -> None:
    cellpainting_at: int | None = None
    catch_all_at: int | None = None
    for index, route in enumerate(main_app.routes):
        paths = _route_paths(route)
        if "/api/cellpainting/summary" in paths:
            cellpainting_at = index
        if "/{full_path:path}" in paths:
            catch_all_at = index
    assert cellpainting_at is not None
    if catch_all_at is not None:
        assert cellpainting_at < catch_all_at


def test_close_db_is_safe_when_unopened() -> None:
    cellpainting._db = None
    asyncio.run(cellpainting.close_db())
