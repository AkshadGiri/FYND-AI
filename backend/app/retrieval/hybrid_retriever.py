"""Orchestrates the four retrieval modes and records a full, inspectable trace.

    vector         -> Qdrant cosine search only
    bm25           -> BM25 only
    hybrid         -> vector + BM25 fused with RRF
    hybrid_rerank  -> RRF candidates rescored by a cross-encoder
"""

from __future__ import annotations

from dataclasses import dataclass, replace

from app.core.metrics import Timer
from app.retrieval.bm25_search import BM25Index
from app.retrieval.fusion import reciprocal_rank_fusion, single_list_as_fused
from app.retrieval.reranker import Reranker, rerank
from app.retrieval.types import RetrievalMode, RetrievalTrace
from app.retrieval.vector_search import VectorSearcher


@dataclass(frozen=True)
class RetrievalParams:
    vector_top_k: int = 10
    bm25_top_k: int = 10
    rrf_k: int = 60
    rerank_candidates: int = 20
    final_top_k: int = 5

    @classmethod
    def from_settings(cls, s) -> "RetrievalParams":
        return cls(s.vector_top_k, s.bm25_top_k, s.rrf_k, s.rerank_candidates, s.final_top_k)

    def override(self, **kw) -> "RetrievalParams":
        return replace(self, **{k: v for k, v in kw.items() if v is not None})


class HybridRetriever:
    def __init__(self, vector: VectorSearcher, bm25: BM25Index, reranker: Reranker | None, params: RetrievalParams) -> None:
        self.vector = vector
        self.bm25 = bm25
        self.reranker = reranker
        self.params = params

    def retrieve(
        self,
        query: str,
        mode: RetrievalMode = RetrievalMode.HYBRID_RERANK,
        params: RetrievalParams | None = None,
        document_ids: list[str] | None = None,
        owner_id: str | None = None,
    ) -> RetrievalTrace:
        p = params or self.params
        if mode == RetrievalMode.HYBRID_RERANK and self.reranker is None:
            raise ValueError("Reranking mode requested but no reranker is configured")
        timer = Timer()
        trace = RetrievalTrace(
            query=query,
            mode=mode,
            config={
                "vector_top_k": p.vector_top_k,
                "bm25_top_k": p.bm25_top_k,
                "rrf_k": p.rrf_k,
                "rerank_candidates": p.rerank_candidates,
                "final_top_k": p.final_top_k,
                "document_ids": document_ids,
                "embedding_model": self.vector.embedder.model_name,
                "reranker_model": self.reranker.model_name if self.reranker else None,
            },
        )

        if mode in (RetrievalMode.VECTOR, RetrievalMode.HYBRID, RetrievalMode.HYBRID_RERANK):
            with timer.stage("embedding"):
                qvec = self.vector.embed(query)
            with timer.stage("vector_search"):
                trace.vector_results = self.vector.search_vector(qvec, p.vector_top_k, document_ids, owner_id)
        if mode in (RetrievalMode.BM25, RetrievalMode.HYBRID, RetrievalMode.HYBRID_RERANK):
            with timer.stage("bm25_search"):
                trace.bm25_results = self.bm25.search(query, p.bm25_top_k, document_ids, owner_id)

        if mode == RetrievalMode.VECTOR:
            ranked = single_list_as_fused(trace.vector_results)
        elif mode == RetrievalMode.BM25:
            ranked = single_list_as_fused(trace.bm25_results)
        else:
            with timer.stage("rrf"):
                trace.fused_results = reciprocal_rank_fusion(trace.vector_results, trace.bm25_results, p.rrf_k)
            ranked = trace.fused_results

        if mode == RetrievalMode.HYBRID_RERANK:
            cands = [replace(c) for c in ranked[: p.rerank_candidates]]
            with timer.stage("reranking"):
                trace.reranked_results = rerank(self.reranker, query, cands, top_k=0)
            ranked = trace.reranked_results

        trace.final_context = ranked[: p.final_top_k]
        trace.timings_ms = timer.timings
        trace.timings_ms["retrieval_total"] = round(sum(timer.timings.values()), 2)
        return trace
