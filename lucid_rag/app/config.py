"""Application configuration, loaded from the shared `.env` at the repo root.

The reference resolver and this web app read the same `.env`. Gateway credentials
are optional at import time so the app (and tests) can be imported without them;
they are only required when actually calling an upstream service.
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

    # LUCID Globus collection, read without a login. The chat's find_data_files
    # tool fetches its file index from here; the browser has its own copy of
    # this address (VITE_GLOBUS_BASE, frontend/src/lib/globus.ts).
    globus_base_url: str = "https://g-f2ed27.fd635.8443.data.globus.org"

    # LLM gateway (OpenAI-compatible) for the highlighting agent.
    llm_base_url: str = "https://your-gateway.example/v1"
    llm_api_key: str = ""
    llm_model: str = "gpt-4o-mini"

    # RAGStack, called server-side by the chat's search_literature tool. The
    # browser never reaches it: this app no longer proxies /v1.
    ragstack_base_url: str = ""
    ragstack_api_key: str = ""

    # Chat agent (/api/chat): an OpenAI-compatible vLLM server. Separate from
    # llm_* (highlighting).
    chat_base_url: str = "http://mango.cels.anl.gov:8004/v1"
    chat_model: str = "Qwen3.6-35B-A3B"
    chat_api_key: str = ""  # vLLM needs none
    chat_max_tokens: int = 6000
    # Model requests allowed per user turn (each tool round trip is one).
    chat_request_limit: int = 8
    # Dev only: lets the /chat page send another model name per request
    # (X-Chat-Model header). Leave off in prod.
    chat_model_select: bool = False
    # Cost caps for one chat turn. Tool calls count every call, including
    # several the model makes in one response; input tokens sum over the turn.
    chat_tool_calls_limit: int = 16
    chat_input_tokens_limit: int = 400_000
    # Caps on what the browser may send: the whole conversation is resent
    # every turn, so these bound how big a turn can start.
    chat_max_body_bytes: int = 2_000_000
    chat_max_messages: int = 60
    # Chat turns allowed per client (by IP) and for the whole site, per
    # chat_rate_window_seconds. 0 turns a limit off.
    chat_rate_per_client: int = 30
    chat_rate_global: int = 300
    chat_rate_window_seconds: int = 600

    # Shared-password login checked on the server (see lucid_rag/app/auth.py).
    # auth_mode: off | writes | all.
    auth_mode: str = "off"
    # scrypt hash from `python scripts/hash_password.py`. Never the password.
    site_password_hash: str = ""
    # Long random string that signs the session cookie.
    session_secret: str = ""
    session_ttl_hours: float = 24

    # CORS: allowed frontend origins (comma-separated in env if overridden).
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Data locations (relative paths resolve against the repo root).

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
