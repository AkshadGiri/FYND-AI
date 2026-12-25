from __future__ import annotations

from app.retrieval.reranker import rerank
from app.retrieval.types import ChunkRecord, FusedChunk
from tests.conftest import LexicalReranker


def fc(cid: str, text: str, rank: int) -> FusedChunk:
    return FusedChunk(ChunkRecord(cid, "d", "d.md", text, rank, page_number=rank), rrf_score=1 / (60 + rank), rank=rank,
                      vector_rank=rank, vector_score=0.5, bm25_rank=None)


class FixedReranker:
    model_name = "fixed"

    def __init__(self, scores):
        self.scores = scores
        self.seen = []

    def score(self, query, passages):
        self.seen.append((query, passages))
        return self.scores


def test_rerank_reorders_and_preserves_original_metadata():
    cands = [fc("a", "alpha", 1), fc("b", "beta", 2), fc("c", "gamma", 3)]
    r = FixedReranker([0.1, 3.2, -1.0])
    out = rerank(r, "q", cands, top_k=2)
    assert [x.chunk.chunk_id for x in out] == ["b", "a"]
    assert [x.rerank_rank for x in out] == [1, 2]
    b = out[0]
    assert b.rank == 2 and b.vector_rank == 2 and b.rrf_score == 1 / 62 and b.chunk.page_number == 2
    assert b.rerank_score == 3.2
    assert r.seen[0] == ("q", ["alpha", "beta", "gamma"])  # query paired with every candidate


def test_rerank_ties_fall_back_to_fused_rank():
    out = rerank(FixedReranker([1.0, 1.0]), "q", [fc("a", "x", 1), fc("b", "y", 2)], top_k=0)
    assert [x.chunk.chunk_id for x in out] == ["a", "b"]


def test_rerank_empty():
    assert rerank(FixedReranker([]), "q", [], 5) == []


def test_lexical_reranker_prefers_relevant_passage():
    out = rerank(LexicalReranker(), "exit code 137", [fc("a", "caching headers", 1), fc("b", "exit code 137 oom", 2)], 2)
    assert out[0].chunk.chunk_id == "b"
