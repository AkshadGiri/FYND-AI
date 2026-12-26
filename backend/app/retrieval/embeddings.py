"""Embedding providers behind one interface.

* ``SentenceTransformerEmbedder`` – default, local, free.
* ``OpenAICompatibleEmbedder``   – any /v1/embeddings endpoint.
* ``HashingEmbedder``             – deterministic feature-hashing vectors. It has no
  semantic understanding; it exists so unit tests and air-gapped CI can run the
  full pipeline without downloading models. Never the production default.
"""

from __future__ import annotations

import hashlib
import math
import re
import threading
from typing import Protocol

import httpx

from app.core.exceptions import ProviderError


class Embedder(Protocol):
    model_name: str
    dimension: int

    def embed_documents(self, texts: list[str]) -> list[list[float]]: ...

    def embed_query(self, text: str) -> list[float]: ...


class SentenceTransformerEmbedder:
    def __init__(self, model_name: str, batch_size: int = 32) -> None:
        self.model_name = model_name
        self.batch_size = batch_size
        self._model = None
        self._lock = threading.Lock()

    def _load(self):
        with self._lock:
            if self._model is None:
                from sentence_transformers import SentenceTransformer

                self._model = SentenceTransformer(self.model_name, device="cpu")
        return self._model

    @property
    def dimension(self) -> int:
        return int(self._load().get_sentence_embedding_dimension())

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        vecs = self._load().encode(texts, batch_size=self.batch_size, normalize_embeddings=True, show_progress_bar=False)
        return [v.tolist() for v in vecs]

    def embed_query(self, text: str) -> list[float]:
        return self.embed_documents([text])[0]


class FastEmbedEmbedder:
    """Same MiniLM checkpoints via ONNX Runtime (fastembed): ~5x less memory than PyTorch, no GPU stack."""

    def __init__(self, model_name: str, batch_size: int = 8) -> None:
        self.model_name = model_name
        self.batch_size = batch_size
        self._model = None
        self._lock = threading.Lock()
        self._run_lock = threading.Lock()

    def _load(self):
        with self._lock:
            if self._model is None:
                from fastembed import TextEmbedding

                self._model = TextEmbedding(model_name=self.model_name, threads=1)
        return self._model

    @property
    def dimension(self) -> int:
        return len(self.embed_query("dimension probe"))

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        out = []
        model = self._load()
        with self._run_lock:  # one inference at a time: concurrent batches multiply peak RAM on small hosts
            for v in model.embed(texts, batch_size=self.batch_size):
                norm = math.sqrt(float((v * v).sum())) or 1.0
                out.append((v / norm).tolist())
        return out

    def embed_query(self, text: str) -> list[float]:
        return self.embed_documents([text])[0]


class OpenAICompatibleEmbedder:
    def __init__(self, model_name: str, api_base: str, api_key: str, timeout: float = 30.0) -> None:
        self.model_name = model_name
        self._url = api_base.rstrip("/") + "/embeddings"
        self._headers = {"Authorization": f"Bearer {api_key}"}
        self._timeout = timeout
        self._dim: int | None = None

    @property
    def dimension(self) -> int:
        if self._dim is None:
            self._dim = len(self.embed_query("dimension probe"))
        return self._dim

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        try:
            resp = httpx.post(self._url, json={"model": self.model_name, "input": texts}, headers=self._headers, timeout=self._timeout)
            resp.raise_for_status()
        except httpx.HTTPError as exc:
            raise ProviderError(f"Embedding provider failed: {exc}") from exc
        data = sorted(resp.json()["data"], key=lambda d: d["index"])
        return [d["embedding"] for d in data]

    def embed_query(self, text: str) -> list[float]:
        return self.embed_documents([text])[0]


class HashingEmbedder:
    """Bag-of-words + character trigram feature hashing, L2 normalised."""

    def __init__(self, dimension: int = 384) -> None:
        self.model_name = f"hashing-{dimension}"
        self.dimension = dimension

    def _vec(self, text: str) -> list[float]:
        v = [0.0] * self.dimension
        words = re.findall(r"[a-z0-9]+", text.lower())
        feats = words + [w[i : i + 3] for w in words for i in range(max(1, len(w) - 2))]
        for f in feats:
            h = int.from_bytes(hashlib.md5(f.encode()).digest()[:8], "little")
            v[h % self.dimension] += 1.0 if (h >> 63) == 0 else -1.0
        norm = math.sqrt(sum(x * x for x in v)) or 1.0
        return [x / norm for x in v]

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self._vec(t) for t in texts]

    def embed_query(self, text: str) -> list[float]:
        return self._vec(text)


def build_embedder(settings) -> Embedder:
    if settings.embedding_provider == "hash":
        return HashingEmbedder()
    if settings.embedding_provider == "openai":
        key = settings.embedding_api_key or settings.llm_api_key
        if not key:
            raise ValueError("EMBEDDING_PROVIDER=openai requires EMBEDDING_API_KEY or LLM_API_KEY")
        return OpenAICompatibleEmbedder(
            settings.embedding_model, settings.embedding_api_base or settings.llm_api_base, key.get_secret_value()
        )
    if settings.embedding_provider == "fastembed":
        from app.retrieval.onnx_models import int8_name

        name = int8_name(settings.embedding_model) if settings.onnx_int8 else settings.embedding_model
        return FastEmbedEmbedder(name, settings.embedding_batch_size)
    return SentenceTransformerEmbedder(settings.embedding_model, settings.embedding_batch_size)
