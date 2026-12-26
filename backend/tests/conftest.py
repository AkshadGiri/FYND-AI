"""Test fixtures.

External dependencies are replaced with deterministic doubles:
* PostgreSQL -> SQLite (same SQLAlchemy models)
* Qdrant server -> qdrant-client embedded in-memory mode (the real Qdrant query engine)
* sentence-transformers -> HashingEmbedder
* cross-encoder -> LexicalReranker
* LLM API -> ScriptedLLM
"""

from __future__ import annotations

import io
import re
from pathlib import Path
from typing import Iterator

import pytest
from fastapi.testclient import TestClient

from app.core.config import PROJECT_ROOT, Settings
from app.generation.llm_provider import LLMResult
from app.services.container import build_container

ADMIN_EMAIL = "admin@fynd.test"
ADMIN_PASSWORD = "admin-password-123"


class LexicalReranker:
    """Deterministic stand-in for a cross-encoder: query-term overlap ratio, scaled to logit-like range."""

    model_name = "test-lexical-reranker"

    def score(self, query: str, passages: list[str]) -> list[float]:
        q = set(re.findall(r"[a-z0-9_\-]+", query.lower()))
        out = []
        for p in passages:
            terms = set(re.findall(r"[a-z0-9_\-]+", p.lower()))
            out.append(10 * len(q & terms) / max(1, len(q)) - 5)
        return out


class ScriptedLLM:
    """Returns queued responses; records every prompt it receives."""

    model = "scripted-llm"

    def __init__(self, responses: list[str] | None = None) -> None:
        self.responses = list(responses or [])
        self.calls: list[list[dict]] = []
        self.last_usage = {"prompt_tokens": 10, "completion_tokens": 5}

    def complete(self, messages, **kw) -> LLMResult:
        self.calls.append(messages)
        text = self.responses.pop(0) if self.responses else "I couldn't find sufficient evidence in the uploaded documents to answer this question."
        return LLMResult(text=text, model=self.model, usage={"prompt_tokens": 10, "completion_tokens": 5})

    def stream(self, messages, **kw) -> Iterator[str]:
        text = self.complete(messages).text
        for piece in re.findall(r"\S+\s*", text):
            yield piece


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(
        _env_file=None,
        environment="test",
        database_url=f"sqlite:///{tmp_path / 'test.db'}",
        qdrant_location=":memory:",
        qdrant_url=None,
        embedding_provider="hash",
        upload_dir=tmp_path / "uploads",
        llm_api_key=None,
        evaluator_api_key=None,
        rate_limit_per_minute=10_000,
        log_json=False,
        log_level="WARNING",
        chunk_size=120,
        chunk_overlap=20,
        min_rerank_score=-4.0,
        sample_documents_dir=PROJECT_ROOT / "data" / "sample_documents",
        evaluation_dataset_path=PROJECT_ROOT / "data" / "evaluation_dataset" / "dataset.json",
        jwt_secret="test-secret-0123456789abcdef0123456789",
        admin_email=ADMIN_EMAIL,
        admin_password=ADMIN_PASSWORD,
        auth_rate_limit_per_minute=10_000,
    )


@pytest.fixture
def llm() -> ScriptedLLM:
    return ScriptedLLM()


@pytest.fixture
def container(settings, llm):
    c = build_container(settings, reranker=LexicalReranker(), llm=llm)
    c.db.create_all()
    return c


@pytest.fixture
def app(container):
    from app.main import create_app

    return create_app(container)


@pytest.fixture
def client(app):
    """Signed in as the bootstrap admin (created at startup from ADMIN_EMAIL / ADMIN_PASSWORD)."""
    with TestClient(app) as tc:
        login(tc, ADMIN_EMAIL, ADMIN_PASSWORD)
        yield tc


@pytest.fixture
def make_user(app):
    """Factory: a separate signed-in client for a fresh normal user."""
    clients = []

    def _make(email: str = "alice@example.com", password: str = "alice-password-1") -> TestClient:
        tc = TestClient(app)
        tc.__enter__()
        clients.append(tc)
        r = tc.post("/api/auth/signup", json={"email": email, "password": password})
        assert r.status_code == 201, r.text
        tc.headers["Authorization"] = f"Bearer {r.json()['token']}"
        return tc

    yield _make
    for tc in clients:
        tc.__exit__(None, None, None)


def login(tc: TestClient, email: str, password: str) -> dict:
    r = tc.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    tc.headers["Authorization"] = f"Bearer {r.json()['token']}"
    return r.json()


def make_pdf(pages: list[str]) -> bytes:
    """Build a minimal valid PDF (one Helvetica text line per page) with a correct xref table."""
    objs: list[bytes] = []
    n = len(pages)
    kids = " ".join(f"{3 + 2 * i} 0 R" for i in range(n))
    objs.append(b"<< /Type /Catalog /Pages 2 0 R >>")
    objs.append(f"<< /Type /Pages /Kids [{kids}] /Count {n} >>".encode())
    font_id = 3 + 2 * n
    for i, text in enumerate(pages):
        content_id = 4 + 2 * i
        objs.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {content_id} 0 R "
                    f"/Resources << /Font << /F1 {font_id} 0 R >> >> >>".encode())
        safe = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        stream = f"BT /F1 11 Tf 40 740 Td ({safe}) Tj ET".encode()
        objs.append(b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream")
    objs.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    out = io.BytesIO()
    out.write(b"%PDF-1.4\n")
    offsets = []
    for i, body in enumerate(objs, start=1):
        offsets.append(out.tell())
        out.write(f"{i} 0 obj\n".encode() + body + b"\nendobj\n")
    xref = out.tell()
    out.write(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode())
    for off in offsets:
        out.write(f"{off:010d} 00000 n \n".encode())
    out.write(f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    return out.getvalue()


def make_docx(paragraphs: list[str]) -> bytes:
    import docx

    d = docx.Document()
    d.core_properties.title = "Test DOCX"
    for p in paragraphs:
        d.add_paragraph(p)
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()
