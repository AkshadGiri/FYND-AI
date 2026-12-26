"""Cross-encoder reranking (default: cross-encoder/ms-marco-MiniLM-L-6-v2)."""

from __future__ import annotations

import threading
from typing import Protocol

from app.retrieval.types import FusedChunk


class Reranker(Protocol):
    model_name: str

    def score(self, query: str, passages: list[str]) -> list[float]: ...


class CrossEncoderReranker:
    def __init__(self, model_name: str, max_length: int = 512) -> None:
        self.model_name = model_name
        self.max_length = max_length
        self._model = None
        self._lock = threading.Lock()

    def _load(self):
        with self._lock:
            if self._model is None:
                from sentence_transformers import CrossEncoder

                self._model = CrossEncoder(self.model_name, max_length=self.max_length, device="cpu")
        return self._model

    def score(self, query: str, passages: list[str]) -> list[float]:
        if not passages:
            return []
        scores = self._load().predict([(query, p) for p in passages], show_progress_bar=False)
        return [float(s) for s in scores]


class FastEmbedReranker:
    """ONNX build of the same ms-marco MiniLM cross-encoder (Xenova/ms-marco-MiniLM-L-6-v2, ~80 MB)."""

    ALIASES = {"cross-encoder/ms-marco-MiniLM-L-6-v2": "Xenova/ms-marco-MiniLM-L-6-v2",
               "cross-encoder/ms-marco-MiniLM-L-12-v2": "Xenova/ms-marco-MiniLM-L-12-v2"}

    def __init__(self, model_name: str, batch_size: int = 8) -> None:
        self.model_name = self.ALIASES.get(model_name, model_name)
        self.batch_size = batch_size
        self._model = None
        self._lock = threading.Lock()
        self._run_lock = threading.Lock()

    def _load(self):
        with self._lock:
            if self._model is None:
                from fastembed.rerank.cross_encoder import TextCrossEncoder

                self._model = TextCrossEncoder(model_name=self.model_name, threads=1)
        return self._model

    def score(self, query: str, passages: list[str]) -> list[float]:
        if not passages:
            return []
        model = self._load()
        with self._run_lock:
            return [float(s) for s in model.rerank(query, passages, batch_size=self.batch_size)]


def build_reranker(settings) -> Reranker | None:
    if not settings.reranker_enabled:
        return None
    if settings.reranker_provider == "fastembed":
        if settings.onnx_int8:
            from app.retrieval.onnx_models import int8_name

            return FastEmbedReranker(int8_name(settings.reranker_model), settings.reranker_batch_size)
        return FastEmbedReranker(settings.reranker_model, settings.reranker_batch_size)
    return CrossEncoderReranker(settings.reranker_model)


def rerank(reranker: Reranker, query: str, candidates: list[FusedChunk], top_k: int) -> list[FusedChunk]:
    """Score (query, chunk) pairs jointly and reorder. Original retrieval metadata is preserved."""
    if not candidates:
        return []
    scores = reranker.score(query, [c.chunk.content for c in candidates])
    for c, s in zip(candidates, scores, strict=True):
        c.rerank_score = round(s, 6)
    ordered = sorted(candidates, key=lambda c: (-(c.rerank_score or 0.0), c.rank))
    for i, c in enumerate(ordered, start=1):
        c.rerank_rank = i
    return ordered[:top_k] if top_k else ordered
