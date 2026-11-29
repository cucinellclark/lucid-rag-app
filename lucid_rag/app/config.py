"""Application configuration, loaded from the shared `.env` at the repo root.

The reference resolver and this web app read the same `.env`. Gateway credentials
are optional at import time so the app (and tests) can be imported without them;
they are only required when actually embedding or calling the LLM.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

# Repo root = two levels up from this file (lucid_rag/app/config.py -> repo root).
REPO_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(REPO_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Embeddings gateway (OpenAI-compatible).
    embeddings_base_url: str = "https://your-gateway.example/v1"
    embeddings_api_key: str = ""
    embeddings_model: str = "text-embedding-3-small"

    # LLM gateway (OpenAI-compatible) for the highlighting agent.
    llm_base_url: str = "https://your-gateway.example/v1"
    llm_api_key: str = ""
    llm_model: str = "gpt-4o-mini"

    # Upstream RAGStack + LLM gateway (proxied by this app; browser never talks to them).
    ragstack_base_url: str = ""
    ragstack_api_key: str = ""
    llm_gateway_url: str = ""

    # Data locations (relative paths resolve against the repo root).
    lancedb_path: str = "corpus/lancedb"
    lancedb_table: str = "chunks"
    corpus_dir: str = "corpus/all_markdown"
    references_csv: str = "corpus/references.csv"

    # Chunking.
    chunk_tokens: int = 500
    chunk_overlap: int = 75

    # Retrieval.
    search_top_k_chunks: int = 30
    search_top_k_papers: int = 10
    # Max passages surfaced per paper (best-scoring first). <= 0 means no cap.
    search_max_chunks_per_paper: int = 3

    # CORS: allowed frontend origins (comma-separated in env if overridden).
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Gene Explorer expression database.
    expression_db_path: str = "data/lucid_expression.db"

    # Hallmark pathway scores. Separate file so build_expression_db.py can
    # keep dropping and recreating the expression database.
    pathway_db_path: str = "data/lucid_pathway.db"

    # RPE1 Experiment 4 single-cell contrasts. Separate from the bulk
    # expression and pathway databases.
    scrna_db_path: str = "data/lucid_scrna.db"

    # Four-experiment RPE1 DNA mutation counts. A TSV, not a database.
    mutation_counts_path: str = "data/mutations/all_experiments_mutation_counts.tsv"

    # Cell Painting dose plates. The results directory is read-only NFS data.
    # Annotations live in a separate writable database, not lucid_expression.db.
    cellpainting_results_dir: str = (
        "/nfs/ml_lab/projects/ml_lab/LUCID/CellPainting/analysis/results_doseplates_v1"
    )
    cellpainting_db_path: str = "data/cellpainting_annotations.db"

    # Logging verbosity (DEBUG, INFO, WARNING, ERROR).
    log_level: str = "INFO"

    def _abs(self, p: str) -> Path:
        path = Path(p)
        return path if path.is_absolute() else REPO_ROOT / path

    @property
    def lancedb_path_abs(self) -> Path:
        return self._abs(self.lancedb_path)

    @property
    def corpus_dir_abs(self) -> Path:
        return self._abs(self.corpus_dir)

    @property
    def references_csv_abs(self) -> Path:
        return self._abs(self.references_csv)

    @property
    def expression_db_path_abs(self) -> Path:
        return self._abs(self.expression_db_path)

    @property
    def pathway_db_path_abs(self) -> Path:
        return self._abs(self.pathway_db_path)

    @property
    def scrna_db_path_abs(self) -> Path:
        return self._abs(self.scrna_db_path)

    @property
    def mutation_counts_path_abs(self) -> Path:
        return self._abs(self.mutation_counts_path)

    @property
    def cellpainting_results_dir_abs(self) -> Path:
        return self._abs(self.cellpainting_results_dir)

    @property
    def cellpainting_db_path_abs(self) -> Path:
        return self._abs(self.cellpainting_db_path)

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
