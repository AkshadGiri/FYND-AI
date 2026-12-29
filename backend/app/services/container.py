"""Dependency wiring. One container per process; tests build their own with fakes."""

from __future__ import annotations

from dataclasses import dataclass

from app.core.config import Settings
from app.core.security import RateLimiter
from app.database.session import Database
from app.evaluation.ragas_evaluator import RagasEvaluator
from app.evaluation.runner import EvaluationRunner
from app.generation.answer_generator import AnswerGenerator
from app.generation.citation_validator import CitationValidator
from app.generation.llm_provider import LLMProvider, build_llm
from app.ingestion.chunker import ChunkingConfig
from app.ingestion.pipeline import IngestionService
from app.retrieval.bm25_search import BM25Index
from app.retrieval.embeddings import Embedder, build_embedder
from app.retrieval.hybrid_retriever import HybridRetriever, RetrievalParams
from app.retrieval.reranker import Reranker, build_reranker
from app.retrieval.vector_search import VectorSearcher
from app.vectorstore.qdrant_client import QdrantVectorStore


@dataclass
class Container:
    settings: Settings
    db: Database
    embedder: Embedder
    reranker: Reranker | None
    store: QdrantVectorStore
    bm25: BM25Index
    retriever: HybridRetriever
    ingestion: IngestionService
    llm: LLMProvider | None
    generator: AnswerGenerator
    evaluation: EvaluationRunner
    login_limiter: RateLimiter  # sign-in attempts per email


def build_container(
    settings: Settings,
    *,
    db: Database | None = None,
    embedder: Embedder | None = None,
    reranker: Reranker | None = None,
    store: QdrantVectorStore | None = None,
    llm: LLMProvider | None = None,
    use_default_reranker: bool = True,
    use_default_llm: bool = True,
) -> Container:
    db = db or Database(settings.database_url, settings.db_pool_size, settings.db_max_overflow)
    embedder = embedder or build_embedder(settings)
    if reranker is None and use_default_reranker:
        reranker = build_reranker(settings)
    store = store or QdrantVectorStore.from_settings(settings, embedder.dimension)
    bm25 = BM25Index()
    retriever = HybridRetriever(VectorSearcher(embedder, store), bm25, reranker, RetrievalParams.from_settings(settings))
    ingestion = IngestionService(
        db, store, bm25, embedder,
        ChunkingConfig(settings.chunk_size, settings.chunk_overlap, settings.chunk_max_length, settings.chunking_strategy),
        settings.upload_dir,
    )
    if llm is None and use_default_llm:
        llm = build_llm(settings)
    entail = None
    if settings.citation_llm_entailment and llm is not None:
        entail = lambda prompt: llm.complete([{"role": "user", "content": prompt}], temperature=0, max_tokens=5).text  # noqa: E731
    validator = CitationValidator(settings.citation_support_threshold, settings.citation_weak_threshold,
                                  embed=embedder.embed_documents, entailment=entail)
    generator = AnswerGenerator(llm, validator, settings.min_rerank_score, settings.citation_max_regenerations)
    evaluation = EvaluationRunner(db, settings, embedder, reranker, generator, RagasEvaluator(settings))
    login_limiter = RateLimiter(settings.login_max_failures, settings.login_failure_window_minutes * 60)
    return Container(settings, db, embedder, reranker, store, bm25, retriever, ingestion, llm, generator, evaluation, login_limiter)
