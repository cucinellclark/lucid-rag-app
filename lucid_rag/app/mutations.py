"""RPE1 DNA mutation counts for the four-experiment comparison.

Reads the per-library TSV. Does not open VCFs and does not use a database.
Experiment 4 in this table is the genotype-matched call set.
"""

from __future__ import annotations

import csv
import logging
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from lucid_rag.app.config import get_settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/mutations", tags=["mutations"])

# Filename says wild type. The nick is knockout, so these were called against
# knockout d0. The chart labels them with the filename genotype and hatches them.
MISLABELED_KO = frozenset({
    "WT_DNA_dJ_week_5",
    "DNA_WT_dI_week_9",
    "DNA_WT_dJ_week_9",
})

# Experiment 3 grid includes this library even though the TSV has no row.
_MISSING_1_WK5 = {
    "experiment": 3,
    "sample": "1_wk5",
    "dose": "1",
    "week": 5,
    "reason": "No FINAL.vcf.gz. The RUFUS job crashed in Overlap.",
}


class MutationLibrary(BaseModel):
    experiment: int
    sample: str
    dose: str
    week: int
    replicate: str | None
    # Filename genotype. The three contaminated libraries stay wild type here.
    genotype: str
    # Genotype column in the TSV, which is the nick genotype.
    nick_genotype: str
    contaminated: bool
    n_controls: int
    n_snp: int
    n_indel: int
    n_large_indel: int
    n_bnd_final: int
    n_bnd_filtered: int
    median_vaf: float | None
    median_dp: float | None


class MissingLibrary(BaseModel):
    experiment: int
    sample: str
    dose: str
    week: int
    reason: str


class MutationsResponse(BaseModel):
    libraries: list[MutationLibrary]
    missing: list[MissingLibrary]


def filename_genotype(sample: str) -> str:
    """Genotype written on the library name, before the nick-level call."""
    if sample.startswith("WT_") or sample.startswith("DNA_WT_") or "_WT_" in sample:
        return "WT"
    return "KO"


def _optional_str(value: str) -> str | None:
    text = value.strip()
    return text or None


def _optional_float(value: str) -> float | None:
    text = value.strip()
    if not text:
        return None
    return float(text)


def read_counts(path: Path) -> list[MutationLibrary]:
    """Parse the per-library count table. Ignores any VCF path column."""
    with path.open(newline="") as handle:
        rows = list(csv.DictReader(handle, delimiter="\t"))
    libraries: list[MutationLibrary] = []
    for row in rows:
        sample = row["sample"]
        nick = row["genotype"]
        libraries.append(
            MutationLibrary(
                experiment=int(row["experiment"]),
                sample=sample,
                dose=row["dose"],
                week=int(row["week"]),
                replicate=_optional_str(row.get("replicate", "")),
                genotype=filename_genotype(sample),
                nick_genotype=nick,
                contaminated=sample in MISLABELED_KO,
                n_controls=int(row["n_controls"]),
                n_snp=int(row["n_snp"]),
                n_indel=int(row["n_indel"]),
                n_large_indel=int(row["n_large_indel"]),
                n_bnd_final=int(row["n_bnd_final"]),
                n_bnd_filtered=int(row["n_bnd_filtered"]),
                median_vaf=_optional_float(row.get("median_vaf", "")),
                median_dp=_optional_float(row.get("median_dp", "")),
            )
        )
    return libraries


def missing_libraries(libraries: list[MutationLibrary]) -> list[MissingLibrary]:
    """Keep the crashed experiment 3 library on the chart until a row exists."""
    present = {(row.experiment, row.dose, row.week) for row in libraries}
    key = (
        _MISSING_1_WK5["experiment"],
        _MISSING_1_WK5["dose"],
        _MISSING_1_WK5["week"],
    )
    if key in present:
        return []
    return [MissingLibrary(**_MISSING_1_WK5)]


def load_response() -> MutationsResponse:
    path = get_settings().mutation_counts_path_abs
    if not path.is_file():
        logger.error("Mutation counts not found at %s", path)
        raise HTTPException(status_code=500, detail="Mutation counts file not found.")
    libraries = read_counts(path)
    return MutationsResponse(libraries=libraries, missing=missing_libraries(libraries))


@router.get("/rpe1", response_model=MutationsResponse)
async def rpe1_mutations() -> MutationsResponse:
    """Per-library SNP and indel counts for the four RPE1 DNA experiments."""
    return load_response()
