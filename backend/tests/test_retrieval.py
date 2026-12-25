from __future__ import annotations

import pytest

from app.core.security import validate_upload
from app.retrieval.bm25_search import BM25Index, tokenize
from app.retrieval.fusion import reciprocal_rank_fusion
from app.retrieval.types import ChunkRecord, RetrievalMode, ScoredChunk


def rec(cid: str, text: str = "", doc: str = "d1") -> ChunkRecord:
    return ChunkRecord(cid, doc, f"{doc}.md", text or cid, 0)


def sc(cid: str, rank: int, method: str, score: float = 1.0) -> ScoredChunk:
    return ScoredChunk(rec(cid), score, rank, method)


def test_tokenizer_keeps_technical_identifiers():
    toks = tokenize("Set GW_FAILOVER_SECONDARY on HTTP/2 when PAY-4012 occurs in v1.2.3")
    for t in ("gw_failover_secondary", "gw", "failover", "http/2", "pay-4012", "4012", "v1.2.3"):
        assert t in toks
    assert "on" not in toks and "when" not in toks


def test_bm25_exact_keyword_ranking_and_filter():
    idx = BM25Index()
    idx.add([rec("a", "error PAY-4012 means currency mismatch", "d1"),
             rec("b", "general payment errors and retries", "d1"),
             rec("c", "PAY-4012 is also mentioned here", "d2"),
             rec("d", "unrelated text about kubernetes probes", "d2")])
    res = idx.search("PAY-4012", 10)
    assert {r.chunk.chunk_id for r in res} == {"a", "c"}
    assert [r.rank for r in res] == [1, 2]
    assert all(r.score > 0 for r in res)
    only_d2 = idx.search("PAY-4012", 10, document_ids=["d2"])
    assert [r.chunk.chunk_id for r in only_d2] == ["c"]
    assert idx.search("the and of", 5) == []  # stopwords only


def test_rrf_formula_dedup_and_provenance():
    vector = [sc("a", 1, "vector", 0.9), sc("b", 2, "vector", 0.8), sc("c", 3, "vector", 0.1)]
    bm25 = [sc("c", 1, "bm25", 12.0), sc("a", 2, "bm25", 9.0), sc("d", 3, "bm25", 1.0)]
    fused = reciprocal_rank_fusion(vector, bm25, k=60)
    by_id = {f.chunk.chunk_id: f for f in fused}
    assert len(fused) == 4  # deduplicated
    assert by_id["a"].rrf_score == pytest.approx(1 / 61 + 1 / 62)
    assert by_id["c"].rrf_score == pytest.approx(1 / 63 + 1 / 61)
    assert by_id["d"].rrf_score == pytest.approx(1 / 63)
    assert fused[0].chunk.chunk_id == "a" and fused[0].rank == 1
    assert by_id["a"].sources == ["vector", "bm25"] and by_id["d"].sources == ["bm25"]
    assert (by_id["c"].vector_rank, by_id["c"].bm25_rank, by_id["c"].bm25_score) == (3, 1, 12.0)


def test_rrf_ignores_raw_score_scale():
    # a huge BM25 score must not dominate: only ranks matter
    v = [sc("x", 1, "vector", 0.01)]
    b = [sc("y", 1, "bm25", 9999.0)]
    fused = reciprocal_rank_fusion(v, b, k=60)
    assert fused[0].rrf_score == fused[1].rrf_score


def test_rrf_empty_inputs():
    assert reciprocal_rank_fusion([], [], 60) == []


@pytest.fixture
def indexed(container):
    docs = {
        "cache.md": "The stale-while-revalidate directive serves stale content while revalidating. " * 8,
        "k8s.md": "OOMKilled containers exit with exit code 137 after exceeding the memory limit. " * 8,
        "pay.txt": "Error PAY-4012 indicates an issuer currency mismatch and is not retryable. " * 8,
    }
    ids = {}
    for name, text in docs.items():
        mime = "text/plain" if name.endswith(".txt") else "text/markdown"
        ids[name] = container.ingestion.ingest_sync(validate_upload(name, mime, text.encode(), 5))
    return container, ids


def test_vector_search_returns_scores_metadata_and_filters(indexed):
    c, ids = indexed
    res = c.retriever.vector.search("exit code 137 memory limit", 3)
    assert res[0].chunk.document_name == "k8s.md"
    assert res[0].score >= res[-1].score and res[0].method == "vector"
    filtered = c.retriever.vector.search("exit code 137", 5, document_ids=[ids["cache.md"]])
    assert filtered and all(r.chunk.document_id == ids["cache.md"] for r in filtered)


@pytest.mark.parametrize("mode", list(RetrievalMode))
def test_all_four_modes_produce_traces(indexed, mode):
    c, _ = indexed
    trace = c.retriever.retrieve("PAY-4012 currency mismatch", mode)
    assert trace.final_context, mode
    assert trace.final_context[0].chunk.document_name == "pay.txt"
    assert len(trace.final_context) <= c.retriever.params.final_top_k
    if mode == RetrievalMode.VECTOR:
        assert trace.vector_results and not trace.bm25_results and not trace.fused_results
    if mode == RetrievalMode.BM25:
        assert trace.bm25_results and not trace.vector_results
    if mode in (RetrievalMode.HYBRID, RetrievalMode.HYBRID_RERANK):
        assert trace.fused_results and "rrf" in trace.timings_ms
    if mode == RetrievalMode.HYBRID_RERANK:
        assert trace.reranked_results and trace.final_context[0].rerank_score is not None
        assert "reranking" in trace.timings_ms
    d = trace.to_dict()
    assert d["mode"] == mode.value and d["timings_ms"]["retrieval_total"] >= 0
