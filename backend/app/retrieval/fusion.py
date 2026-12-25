"""Reciprocal Rank Fusion.

RRF(d) = Σ_i 1 / (k + rank_i(d))

Only ranks are combined: cosine similarities and BM25 scores live on
incompatible scales, so adding raw scores would be meaningless.
"""

from __future__ import annotations

from app.retrieval.types import FusedChunk, ScoredChunk


def reciprocal_rank_fusion(
    vector_results: list[ScoredChunk], bm25_results: list[ScoredChunk], k: int = 60
) -> list[FusedChunk]:
    if k < 0:
        raise ValueError("RRF constant k must be non-negative")
    fused: dict[str, FusedChunk] = {}
    for results, kind in ((vector_results, "vector"), (bm25_results, "bm25")):
        for r in results:
            fc = fused.get(r.chunk.chunk_id)
            if fc is None:
                fc = fused[r.chunk.chunk_id] = FusedChunk(chunk=r.chunk, rrf_score=0.0, rank=0)
            if kind == "vector":
                if fc.vector_rank is not None:  # defensive dedupe within one list
                    continue
                fc.vector_rank, fc.vector_score = r.rank, r.score
            else:
                if fc.bm25_rank is not None:
                    continue
                fc.bm25_rank, fc.bm25_score = r.rank, r.score
            fc.rrf_score += 1.0 / (k + r.rank)
    ordered = sorted(
        fused.values(),
        key=lambda f: (-f.rrf_score, min(x for x in (f.vector_rank, f.bm25_rank) if x is not None), f.chunk.chunk_id),
    )
    for i, f in enumerate(ordered, start=1):
        f.rank = i
        f.rrf_score = round(f.rrf_score, 8)
    return ordered


def single_list_as_fused(results: list[ScoredChunk]) -> list[FusedChunk]:
    """Wrap a single retriever's ranking so every mode returns the same shape."""
    out = []
    for r in results:
        f = FusedChunk(chunk=r.chunk, rrf_score=0.0, rank=r.rank)
        if r.method == "vector":
            f.vector_rank, f.vector_score = r.rank, r.score
        else:
            f.bm25_rank, f.bm25_score = r.rank, r.score
        out.append(f)
    return out
