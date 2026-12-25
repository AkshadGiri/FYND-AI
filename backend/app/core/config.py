"""Central, environment-driven configuration for FYND RAG.

Every tunable (retrieval top-K, RRF constant, chunking, models, providers) is
read from environment variables (prefix-free, see .env.example) so that
retrieval experiments never require code changes.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(".env", "../.env"), extra="ignore")

    # --- Application -------------------------------------------------------
    app_name: str = "FYND RAG"
    environment: Literal["development", "test", "production"] = "development"
    log_level: str = "INFO"
    log_json: bool = True
    cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:5173", "http://localhost:8080"])
    rate_limit_per_minute: int = 120
    rate_limit_enabled: bool = True

    # --- Storage -----------------------------------------------------------
    database_url: str = "postgresql+psycopg://fynd:fynd@localhost:5432/fynd"
    upload_dir: Path = PROJECT_ROOT / "data" / "uploads"
    sample_documents_dir: Path = PROJECT_ROOT / "data" / "sample_documents"
    evaluation_dataset_path: Path = PROJECT_ROOT / "data" / "evaluation_dataset" / "dataset.json"
    max_upload_mb: int = 25

    # --- Qdrant ------------------------------------------------------------
    # "url" mode talks to a Qdrant server; ":memory:" or a filesystem path uses
    # qdrant-client's embedded local mode (used by tests and the eval corpus).
    qdrant_url: str | None = "http://localhost:6333"
    qdrant_location: str | None = None
    qdrant_api_key: SecretStr | None = None
    qdrant_collection: str = "fynd_chunks"

    # --- Embeddings --------------------------------------------------------
    embedding_provider: Literal["sentence-transformers", "openai", "hash"] = "sentence-transformers"
    embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"
    embedding_api_base: str | None = None
    embedding_api_key: SecretStr | None = None
    embedding_batch_size: int = 32

    # --- Chunking ----------------------------------------------------------
    chunk_size: int = 800
    chunk_overlap: int = 120
    chunk_max_length: int = 1200
    chunking_strategy: Literal["sentence", "fixed"] = "sentence"

    # --- Retrieval ---------------------------------------------------------
    vector_top_k: int = 10
    bm25_top_k: int = 10
    rrf_k: int = 60
    rerank_candidates: int = 20
    final_top_k: int = 5
    reranker_enabled: bool = True
    reranker_model: str = "cross-encoder/ms-marco-MiniLM-L-6-v2"
    default_retrieval_mode: Literal["vector", "bm25", "hybrid", "hybrid_rerank"] = "hybrid_rerank"
    # Below this cross-encoder logit the top chunk is treated as "no evidence".
    min_rerank_score: float = -6.0

    # --- LLM ---------------------------------------------------------------
    llm_api_base: str = "https://api.openai.com/v1"
    llm_api_key: SecretStr | None = None
    llm_model: str = "gpt-4o-mini"
    llm_temperature: float = 0.1
    llm_max_tokens: int = 900
    llm_timeout_seconds: float = 60.0

    # --- Citation validation ----------------------------------------------
    citation_support_threshold: float = 0.35
    citation_weak_threshold: float = 0.2
    citation_llm_entailment: bool = False
    citation_max_regenerations: int = 1

    # --- Evaluation --------------------------------------------------------
    evaluator_api_base: str | None = None
    evaluator_api_key: SecretStr | None = None
    evaluator_model: str | None = None
    evaluator_embedding_model: str = "text-embedding-3-small"
    eval_chunk_size: int = 220
    eval_chunk_overlap: int = 40
    eval_top_k: int = 5

    @property
    def llm_configured(self) -> bool:
        return bool(self.llm_api_key and self.llm_api_key.get_secret_value())

    @property
    def evaluator_configured(self) -> bool:
        key = self.evaluator_api_key or self.llm_api_key
        return bool(key and key.get_secret_value())

    def public_retrieval_config(self) -> dict:
        return {
            "vector_top_k": self.vector_top_k,
            "bm25_top_k": self.bm25_top_k,
            "rrf_k": self.rrf_k,
            "rerank_candidates": self.rerank_candidates,
            "final_top_k": self.final_top_k,
            "reranker_model": self.reranker_model,
            "embedding_model": self.embedding_model,
            "embedding_provider": self.embedding_provider,
            "chunk_size": self.chunk_size,
            "chunk_overlap": self.chunk_overlap,
            "llm_model": self.llm_model if self.llm_configured else None,
            "min_rerank_score": self.min_rerank_score,
        }


@lru_cache
def get_settings() -> Settings:
    return Settings()
