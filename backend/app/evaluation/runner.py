"""Evaluation run orchestration.

The benchmark uses an *isolated* corpus: the sample documents are indexed into a
separate Qdrant collection and BM25 index, so user uploads never contaminate
benchmark numbers and runs are reproducible. Embedding model, reranker and
retrieval code are the same objects the live application uses.
"""

from __future__ import annotations

import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from qdrant_client import QdrantClient

from app.core.logging import get_logger
from app.database.models import EvaluationResult, EvaluationRun
from app.database.session import Database
from app.evaluation.dataset import EvalDataset, RelevanceJudge, load_dataset
from app.evaluation.ragas_evaluator import RagasEvaluator, RagasSample
from app.evaluation.retrieval_metrics import aggregate, compute_all
from app.generation.answer_generator import AnswerGenerator
from app.generation.followups import Turn, contextualise
from app.ingestion.chunker import ChunkingConfig, chunk_document
from app.ingestion.parser import parse_document
from app.retrieval.bm25_search import BM25Index
from app.retrieval.embeddings import Embedder
from app.retrieval.hybrid_retriever import HybridRetriever, RetrievalParams
from app.retrieval.reranker import Reranker
from app.retrieval.types import ChunkRecord, RetrievalMode
from app.retrieval.vector_search import VectorSearcher
from app.vectorstore.qdrant_client import QdrantVectorStore

log = get_logger(__name__)
EVAL_NAMESPACE = uuid.UUID("6f1d2c1e-6c55-4d4e-9b8e-3f0b6f3b9e21")


@dataclass
class EvalCorpus:
    retriever: HybridRetriever
    chunks: dict[str, str]
    doc_names: list[str]
    chunk_count: int


def build_eval_corpus(dataset: EvalDataset, docs_dir: Path, embedder: Embedder, reranker: Reranker | None,
                      chunking: ChunkingConfig) -> EvalCorpus:
    store = QdrantVectorStore(QdrantClient(location=":memory:"), "fynd_eval", embedder.dimension)
    bm25 = BM25Index()
    records: list[ChunkRecord] = []
    for name in dataset.documents:
        path = Path(docs_dir) / name
        file_type = path.suffix.lstrip(".").lower()
        parsed = parse_document(path.read_bytes(), "md" if file_type == "markdown" else file_type)
        doc_id = str(uuid.uuid5(EVAL_NAMESPACE, name))
        for p in chunk_document(parsed, chunking):
            records.append(ChunkRecord(str(uuid.uuid5(EVAL_NAMESPACE, f"{name}#{p.chunk_index}")), doc_id, name,
                                       p.content, p.chunk_index, p.page_number, p.metadata))
    store.upsert(records, embedder.embed_documents([r.content for r in records]))
    bm25.add(records)
    retriever = HybridRetriever(VectorSearcher(embedder, store), bm25, reranker, RetrievalParams())
    return EvalCorpus(retriever, {r.chunk_id: r.content for r in records}, dataset.documents, len(records))


class EvaluationRunner:
    def __init__(self, db: Database, settings, embedder: Embedder, reranker: Reranker | None,
                 generator: AnswerGenerator, ragas: RagasEvaluator) -> None:
        self.db, self.settings, self.embedder, self.reranker = db, settings, embedder, reranker
        self.generator, self.ragas = generator, ragas
        self._corpus_cache: dict[tuple, EvalCorpus] = {}

    def dataset(self) -> EvalDataset:
        return load_dataset(self.settings.evaluation_dataset_path)

    def corpus(self, dataset: EvalDataset, chunking: ChunkingConfig) -> EvalCorpus:
        key = (dataset.version, chunking.chunk_size, chunking.chunk_overlap, chunking.strategy, self.embedder.model_name)
        if key not in self._corpus_cache:
            self._corpus_cache[key] = build_eval_corpus(dataset, self.settings.sample_documents_dir, self.embedder,
                                                        self.reranker, chunking)
        return self._corpus_cache[key]

    def create_run(self, config: dict) -> str:
        ds = self.dataset()
        with self.db.session() as s:
            run = EvaluationRun(dataset_version=f"{ds.name}@{ds.version}", configuration=config, status="pending")
            s.add(run)
            s.flush()
            return run.id

    def execute(self, run_id: str) -> None:
        with self.db.session() as s:
            run = s.get(EvaluationRun, run_id)
            run.status = "running"
            config = dict(run.configuration)
        try:
            metrics = self._execute(run_id, config)
            with self.db.session() as s:
                run = s.get(EvaluationRun, run_id)
                run.metrics, run.status, run.completed_at = metrics, "completed", datetime.now(timezone.utc)
        except Exception as exc:
            log.exception("evaluation run failed", extra={"run_id": run_id})
            with self.db.session() as s:
                run = s.get(EvaluationRun, run_id)
                run.status, run.error, run.completed_at = "failed", f"{type(exc).__name__}: {exc}", datetime.now(timezone.utc)

    def _execute(self, run_id: str, config: dict) -> dict:
        ds = self.dataset()
        k = int(config["top_k"])
        chunking = ChunkingConfig(config["chunk_size"], config["chunk_overlap"], max(config["chunk_size"], 1200))
        corpus = self.corpus(ds, chunking)
        judge = RelevanceJudge(corpus.chunks)
        params = RetrievalParams(
            vector_top_k=max(config["vector_top_k"], k), bm25_top_k=max(config["bm25_top_k"], k),
            rrf_k=config["rrf_k"], rerank_candidates=max(config["rerank_candidates"], k), final_top_k=k,
        )
        dataset_warnings = {q.id: judge.unmatched_passages(q) for q in ds.questions if judge.unmatched_passages(q)}

        retrieval_summary: dict[str, dict] = {}
        rows_to_store: list[EvaluationResult] = []
        traces_for_generation: dict[str, object] = {}
        for strategy in config["strategies"]:
            mode = RetrievalMode(strategy)
            if mode == RetrievalMode.HYBRID_RERANK and self.reranker is None:
                retrieval_summary[strategy] = {"status": "skipped", "reason": "reranker disabled"}
                continue
            per_q, latencies, by_type = [], [], {}
            for q in ds.questions:
                t0 = time.perf_counter()
                trace = corpus.retriever.retrieve(q.question, mode, params)
                latencies.append((time.perf_counter() - t0) * 1000)
                retrieved = [c.chunk.chunk_id for c in trace.final_context]
                relevant = judge.relevant_chunk_ids(q)
                m = compute_all(retrieved, relevant, k)
                per_q.append(m)
                by_type.setdefault(q.query_type, []).append(m)
                if strategy == config["generation_strategy"]:
                    traces_for_generation[q.id] = trace
                rows_to_store.append(EvaluationResult(
                    evaluation_run_id=run_id, question_id=q.id, strategy=strategy, question=q.question,
                    retrieval_metrics={**m, "relevant_chunk_ids": sorted(relevant), "query_type": q.query_type,
                                       "latency_ms": round(latencies[-1], 2)},
                    retrieved_chunks=[{"chunk_id": c.chunk.chunk_id, "document_name": c.chunk.document_name,
                                       "chunk_index": c.chunk.chunk_index, "relevant": c.chunk.chunk_id in relevant,
                                       "rrf_score": c.rrf_score, "rerank_score": c.rerank_score,
                                       "vector_rank": c.vector_rank, "bm25_rank": c.bm25_rank,
                                       "content": c.chunk.content[:400]} for c in trace.final_context],
                ))
            agg = aggregate(per_q)
            agg["avg_latency_ms"] = round(sum(latencies) / len(latencies), 2) if latencies else None
            agg["by_query_type"] = {t: aggregate(v) for t, v in by_type.items()}
            agg["status"] = "completed"
            retrieval_summary[strategy] = agg

        generation_summary: dict = {"status": "skipped", "reason": "generation disabled for this run"}
        ragas_summary: dict = {"status": "skipped", "reason": "generation disabled for this run"}
        if config.get("include_generation") and traces_for_generation:
            generation_summary, ragas_summary = self._generation_eval(ds, traces_for_generation, rows_to_store, config)

        with self.db.session() as s:
            s.add_all(rows_to_store)

        return {
            "k": k,
            "retrieval": retrieval_summary,
            "generation": generation_summary,
            "ragas": ragas_summary,
            "follow_ups": self._follow_up_eval(ds, corpus, judge, params, config),
            "corpus": {"documents": len(corpus.doc_names), "chunks": corpus.chunk_count},
            "questions": len(ds.questions),
            "dataset_warnings": dataset_warnings,
        }

    def _follow_up_eval(self, ds: EvalDataset, corpus: EvalCorpus, judge: RelevanceJudge, params: RetrievalParams, config: dict) -> dict:
        """Retrieval for follow-up questions as typed, and after resolving them against the conversation."""
        mode = RetrievalMode(config["generation_strategy"])
        if mode == RetrievalMode.HYBRID_RERANK and self.reranker is None:
            mode = RetrievalMode.HYBRID
        if not ds.follow_ups:
            return {"status": "skipped", "reason": "no follow-up cases in the dataset"}
        raw, resolved, cases = [], [], []
        for case in ds.follow_ups:
            turns: list[Turn] = []
            for h in case.history:
                turns.append(Turn(contextualise(h, turns, self.generator.llm).query, ""))
            query = contextualise(case.question, turns, self.generator.llm).query
            relevant = judge.relevant_chunk_ids(case)
            for q, out in ((case.question, raw), (query, resolved)):
                got = [c.chunk.chunk_id for c in corpus.retriever.retrieve(q, mode, params).final_context]
                out.append(compute_all(got, relevant, params.final_top_k))
            cases.append({"id": case.id, "question": case.question, "query": query, "without_context": raw[-1], "with_context": resolved[-1]})
        return {"status": "completed", "strategy": mode.value, "method": "llm" if self.generator.llm else "key_terms",
                "cases": len(cases), "without_context": aggregate(raw), "with_context": aggregate(resolved), "details": cases}

    def _generation_eval(self, ds: EvalDataset, traces: dict, rows: list[EvaluationResult], config: dict) -> tuple[dict, dict]:
        gen_strategy = config["generation_strategy"]
        samples, statuses, abstain_correct, answered_correct, coverage = [], [], [], [], []
        gen_latency = []
        row_index = {(r.question_id, r.strategy): r for r in rows}
        for q in ds.questions:
            trace = traces.get(q.id)
            if trace is None:
                continue
            res = self.generator.generate(q.question, trace)
            gen_latency.append(res.generation_ms)
            statuses.append(res.status)
            if res.validation:
                coverage.append(res.validation.get("citation_coverage", 0.0))
            abstained = res.status == "insufficient_evidence"
            (abstain_correct if not q.answerable else answered_correct).append(abstained if not q.answerable else not abstained)
            row = row_index[(q.id, gen_strategy)]
            row.generated_answer = res.answer
            row.ragas_metrics = {"answer_status": res.status, "generation_mode": res.mode, "attempts": res.attempts}
            if q.answerable and not abstained:
                samples.append(RagasSample(q.id, q.question, res.answer, [c["content"] for c in res.citations], q.ground_truth))

        n = len(statuses) or 1
        generation = {
            "status": "completed",
            "strategy": gen_strategy,
            "mode": "llm" if self.generator.llm else "extractive",
            "verified_rate": round(statuses.count("verified") / n, 4),
            "failed_validation_rate": round(statuses.count("failed") / n, 4),
            "citation_coverage": round(sum(coverage) / len(coverage), 4) if coverage else None,
            "abstention_accuracy": round(sum(abstain_correct) / len(abstain_correct), 4) if abstain_correct else None,
            "answer_rate_on_answerable": round(sum(answered_correct) / len(answered_correct), 4) if answered_correct else None,
            "avg_generation_ms": round(sum(gen_latency) / len(gen_latency), 2) if gen_latency else None,
        }
        outcome = self.ragas.evaluate(samples)
        for qid, vals in outcome.per_question.items():
            row_index[(qid, gen_strategy)].ragas_metrics = {**row_index[(qid, gen_strategy)].ragas_metrics, **vals}
        return generation, outcome.summary()
