"""The real API for browser tests, with fast stand-ins for the models: python -m tests.e2e_server [port]

Accounts, uploads, ingestion, retrieval and citation validation are the production code on a temporary SQLite file.
The LLM answers from a script; a question containing "slowly" gets a long answer, so that it can be stopped.
"""

from __future__ import annotations

import sys
import tempfile
import time
from pathlib import Path
from typing import Iterator

import uvicorn

from app.core.config import PROJECT_ROOT, Settings
from app.generation.llm_provider import LLMResult
from app.main import create_app
from app.services.container import build_container
from tests.conftest import ADMIN_EMAIL, ADMIN_PASSWORD, LexicalReranker

SENTENCE = "Error PAY-4012 indicates that the card issuer declined the authorization because of a **currency mismatch** [1]."


class DemoLLM:
    model = "demo-llm"
    last_usage: dict = {}

    def complete(self, messages, **kw) -> LLMResult:  # only used to rewrite follow-ups
        return LLMResult(text="Is error PAY-4012 retryable?", model=self.model, usage={})

    def stream(self, messages, **kw) -> Iterator[str]:
        slow = "slowly" in messages[-1]["content"]
        for word in ((SENTENCE + " ") * (30 if slow else 1)).split(" "):
            time.sleep(0.05 if slow else 0.01)
            yield word + " "


def main() -> None:
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8099
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        settings = Settings(
            _env_file=None, environment="test", database_url=f"sqlite:///{Path(tmp) / 'e2e.db'}", qdrant_location=":memory:",
            qdrant_url=None, embedding_provider="hash", upload_dir=Path(tmp) / "uploads", llm_api_key=None, evaluator_api_key=None,
            log_json=False, log_level="WARNING", min_rerank_score=-6.0, rate_limit_per_minute=10_000, auth_rate_limit_per_minute=10_000,
            jwt_secret="e2e-secret-0123456789abcdef0123456789", admin_email=ADMIN_EMAIL, admin_password=ADMIN_PASSWORD, max_upload_mb=1,
            sample_documents_dir=PROJECT_ROOT / "data" / "sample_documents",
            evaluation_dataset_path=PROJECT_ROOT / "data" / "evaluation_dataset" / "dataset.json",
        )
        container = build_container(settings, reranker=LexicalReranker(), llm=DemoLLM())
        container.db.create_all()
        uvicorn.run(create_app(container), host="127.0.0.1", port=port, log_level="warning")


if __name__ == "__main__":
    main()
