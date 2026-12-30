from __future__ import annotations

import math

import pytest

from app.database.models import EvaluationResult, EvaluationRun
from app.evaluation.comparison import best_strategy, compare_runs
from app.evaluation.dataset import RelevanceJudge, load_dataset
from app.evaluation.ragas_evaluator import RagasEvaluator, RagasSample
from app.evaluation.retrieval_metrics import (aggregate, compute_all, hit_rate_at_k, ndcg_at_k, precision_at_k,
                                              recall_at_k, reciprocal_rank)
from app.ingestion.chunker import ChunkingConfig


def test_precision_recall_basic():
    retrieved = ["a", "x", "b", "y", "z"]
    relevant = {"a", "b", "c"}
    assert precision_at_k(retrieved, relevant, 5) == pytest.approx(2 / 5)
    assert recall_at_k(retrieved, relevant, 5) == pytest.approx(2 / 3)
    assert precision_at_k(retrieved, relevant, 1) == 1.0
    assert recall_at_k(retrieved, relevant, 1) == pytest.approx(1 / 3)


def test_mrr_and_hit_rate():
    assert reciprocal_rank(["x", "y", "a"], {"a"}) == pytest.approx(1 / 3)
    assert reciprocal_rank(["x", "y"], {"a"}) == 0.0
    assert hit_rate_at_k(["x", "a"], {"a"}, 1) == 0.0
    assert hit_rate_at_k(["x", "a"], {"a"}, 2) == 1.0


def test_ndcg():
    assert ndcg_at_k(["a", "b"], {"a", "b"}, 2) == pytest.approx(1.0)
    # one relevant item at rank 2 of 2 relevant: DCG = 1/log2(3); IDCG = 1 + 1/log2(3)
    expected = (1 / math.log2(3)) / (1 + 1 / math.log2(3))
    assert ndcg_at_k(["x", "a"], {"a", "b"}, 2) == pytest.approx(expected)


def test_edge_cases_empty_retrieval_and_no_relevant():
    assert precision_at_k([], {"a"}, 5) == 0.0
    assert recall_at_k([], {"a"}, 5) == 0.0
    assert ndcg_at_k([], {"a"}, 5) == 0.0
    m = compute_all(["a", "b"], set(), 5)
    assert all(v is None for v in m.values())  # undefined, not zero


def test_aggregate_skips_undefined():
    agg = aggregate([{"mrr": 1.0}, {"mrr": None}, {"mrr": 0.5}])
    assert agg["mrr"] == 0.75 and agg["evaluated_questions"] == 2


def test_dataset_is_well_formed_and_covers_query_types(settings):
    ds = load_dataset(settings.evaluation_dataset_path)
    assert len(ds.questions) >= 15
    assert len({q.id for q in ds.questions}) == len(ds.questions)
    assert {q.query_type for q in ds.questions} >= {"direct_factual", "semantic", "exact_keyword", "technical_terminology",
                                                    "multi_document", "multi_chunk", "ambiguous", "insufficient_evidence"}
    for d in ds.documents:
        assert (settings.sample_documents_dir / d).exists()


def test_every_relevant_passage_lands_in_a_chunk(container, settings):
    """Guards the dataset against chunk-boundary drift at the default eval chunking."""
    ds = container.evaluation.dataset()
    corpus = container.evaluation.corpus(ds, ChunkingConfig(settings.eval_chunk_size, settings.eval_chunk_overlap))
    judge = RelevanceJudge(corpus.chunks)
    assert {q.id: judge.unmatched_passages(q) for q in ds.questions if judge.unmatched_passages(q)} == {}
    for q in ds.questions:
        assert bool(judge.relevant_chunk_ids(q)) == q.answerable


def test_ragas_skipped_without_evaluator(settings):
    out = RagasEvaluator(settings).evaluate([RagasSample("q", "q", "a", ["c"], "gt")])
    assert out.status == "skipped" and "evaluator" in out.reason.lower()
    assert out.aggregate == {}  # no invented values


def test_full_evaluation_run_persists_real_results(container):
    cfg = {"strategies": ["vector", "bm25", "hybrid", "hybrid_rerank"], "top_k": 5, "include_generation": True,
           "generation_strategy": "hybrid_rerank", "chunk_size": 220, "chunk_overlap": 40, "vector_top_k": 10,
           "bm25_top_k": 10, "rrf_k": 60, "rerank_candidates": 20}
    run_id = container.evaluation.create_run(cfg)
    container.evaluation.execute(run_id)
    with container.db.session() as s:
        run = s.get(EvaluationRun, run_id)
        assert run.status == "completed", run.error
        results = s.query(EvaluationResult).filter_by(evaluation_run_id=run_id).all()
        m = run.metrics
    assert len(results) == 4 * m["questions"]
    for strat in cfg["strategies"]:
        agg = m["retrieval"][strat]
        for key in ("precision@5", "recall@5", "hit_rate@5", "mrr", "ndcg@5"):
            assert 0.0 <= agg[key] <= 1.0
        assert agg["evaluated_questions"] == 18  # 2 unanswerable questions excluded
    assert m["ragas"]["status"] == "skipped"
    assert m["generation"]["mode"] == "llm" and m["generation"]["abstention_accuracy"] is not None
    gen_rows = [r for r in results if r.strategy == "hybrid_rerank"]
    assert all(r.generated_answer is not None for r in gen_rows)
    # BM25 must nail the exact-identifier question
    q03 = next(r for r in results if r.strategy == "bm25" and r.question_id == "q03")
    assert q03.retrieval_metrics["mrr"] == 1.0


def test_compare_and_best_strategy():
    a = {"id": "r1", "created_at": "t1", "configuration": {}, "metrics": {"retrieval": {"bm25": {"mrr": 0.5}, "vector": {"mrr": 0.7}}}}
    b = {"id": "r2", "created_at": "t2", "configuration": {}, "metrics": {"retrieval": {"bm25": {"mrr": 0.6}, "vector": {"mrr": 0.7}}}}
    out = compare_runs([a, b])
    assert out["deltas"]["r2"]["bm25"]["mrr"] == pytest.approx(0.1)
    assert best_strategy(a["metrics"], "mrr") == "vector"
    assert best_strategy(b["metrics"] | {"retrieval": {"x": {"mrr": 1}, "y": {"mrr": 1}}}, "mrr") is None


def test_relevance_separation_reports_the_cost_of_a_threshold():
    from app.evaluation.relevance_check import separation

    perfect = separation([3.0, 4.0], [1.0, 2.0])
    assert perfect["auc"] == 1.0 and perfect["keep_all"] == {"threshold": 3.0, "wrong_caught": 1.0}
    overlapping = separation([1.0, 4.0], [1.0, 2.0])
    assert overlapping["auc"] == 0.625 and overlapping["keep_all"]["wrong_caught"] == 0.0
    assert separation([], [1.0]) == {}


def test_relevance_cases_label_right_wrong_and_unclear_answers():
    from app.evaluation.dataset import EvalDataset
    from app.evaluation.relevance_check import measure
    from app.retrieval.embeddings import HashingEmbedder

    ds = EvalDataset(name="t", version="1", documents=[], questions=[
        {"id": "a", "query_type": "x", "question": "What is a mutex lock?", "ground_truth": "A mutex lock admits one thread.", "relevant_passages": ["admits one thread"]},
        {"id": "b", "query_type": "x", "question": "What is a B-tree index?", "ground_truth": "A B-tree index keeps keys sorted.", "relevant_passages": ["keeps keys sorted"]},
        {"id": "c", "query_type": "x", "question": "Who won the cup?", "ground_truth": "Not in the documents."},
    ])
    out = measure(ds, {"a": "A mutex admits **one** thread. [1]", "b": "Indexes cost writes. [1]", "c": "The cup was silver. [2]"},
                  HashingEmbedder(), None)
    assert {g["id"]: g["relevant"] for g in out["generated"]} == {"a": True, "b": None, "c": False}
    assert out["right_answers"] == 3 and out["wrong_answers"] == 5  # c, plus answers to other questions
    assert set(out["scores"]) == {"cosine", "term_coverage"}
    assert "[1]" not in out["generated"][0]["answer"]
