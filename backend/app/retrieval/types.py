"""Shared data structures flowing through the retrieval pipeline."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from enum import Enum


class RetrievalMode(str, Enum):
    VECTOR = "vector"
    BM25 = "bm25"
    HYBRID = "hybrid"
    HYBRID_RERANK = "hybrid_rerank"


@dataclass
class ChunkRecord:
    """A chunk as it is indexed (the unit of retrieval and citation)."""

    chunk_id: str
    document_id: str
    document_name: str
    content: str
    chunk_index: int
    page_number: int | None = None
    metadata: dict = field(default_factory=dict)


@dataclass
class ScoredChunk:
    chunk: ChunkRecord
    score: float
    rank: int  # 1-based
    method: str

    def to_dict(self) -> dict:
        return {"rank": self.rank, "score": self.score, "method": self.method, **asdict(self.chunk)}


@dataclass
class FusedChunk:
    chunk: ChunkRecord
    rrf_score: float
    rank: int
    vector_rank: int | None = None
    vector_score: float | None = None
    bm25_rank: int | None = None
    bm25_score: float | None = None
    rerank_score: float | None = None
    rerank_rank: int | None = None

    @property
    def sources(self) -> list[str]:
        out = []
        if self.vector_rank is not None:
            out.append("vector")
        if self.bm25_rank is not None:
            out.append("bm25")
        return out

    def to_dict(self) -> dict:
        return {
            "rank": self.rank,
            "rrf_score": self.rrf_score,
            "vector_rank": self.vector_rank,
            "vector_score": self.vector_score,
            "bm25_rank": self.bm25_rank,
            "bm25_score": self.bm25_score,
            "rerank_score": self.rerank_score,
            "rerank_rank": self.rerank_rank,
            "sources": self.sources,
            **asdict(self.chunk),
        }


@dataclass
class RetrievalTrace:
    query: str
    mode: RetrievalMode
    config: dict
    vector_results: list[ScoredChunk] = field(default_factory=list)
    bm25_results: list[ScoredChunk] = field(default_factory=list)
    fused_results: list[FusedChunk] = field(default_factory=list)
    reranked_results: list[FusedChunk] = field(default_factory=list)
    final_context: list[FusedChunk] = field(default_factory=list)
    timings_ms: dict[str, float] = field(default_factory=dict)
    original_query: str | None = None  # what the user typed, when `query` was derived from it
    rewrite: str | None = None  # llm | key_terms

    def to_dict(self) -> dict:
        return {
            "query": self.query,
            "original_query": self.original_query or self.query,
            "rewrite": self.rewrite,
            "mode": self.mode.value,
            "config": self.config,
            "vector_results": [r.to_dict() for r in self.vector_results],
            "bm25_results": [r.to_dict() for r in self.bm25_results],
            "fused_results": [r.to_dict() for r in self.fused_results],
            "reranked_results": [r.to_dict() for r in self.reranked_results],
            "final_context": [r.to_dict() for r in self.final_context],
            "timings_ms": self.timings_ms,
        }
