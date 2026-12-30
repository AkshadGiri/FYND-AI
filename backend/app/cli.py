"""Command line utilities.

    python -m app.cli seed --owner you@example.com   # ingest data/sample_documents into that user's library
    python -m app.cli evaluate [--no-generation] [--top-k 5]
                                         # run the benchmark synchronously and print the results table
    python -m app.cli relevance-check    # measure candidate answer-relevance scores (nothing is switched on)
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import sys

from app.core.config import get_settings
from app.core.exceptions import Conflict
from app.core.logging import configure_logging
from app.core.security import validate_upload
from app.services.container import build_container

MIME = {"md": "text/markdown", "txt": "text/plain", "pdf": "application/pdf",
        "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}


def seed(c, owner_email: str) -> None:
    from sqlalchemy import func, select

    from app.database.models import User

    with c.db.session() as s:
        owner = s.scalar(select(User).where(func.lower(User.email) == owner_email.strip().lower()))
        if owner is None:
            raise SystemExit(f"No user with email {owner_email}; sign up first (or set ADMIN_EMAIL/ADMIN_PASSWORD)")
        owner_id = owner.id
    for path in sorted(c.settings.sample_documents_dir.iterdir()):
        ext = path.suffix.lstrip(".").lower()
        if ext not in MIME:
            continue
        try:
            upload = validate_upload(path.name, MIME.get(ext) or mimetypes.guess_type(path.name)[0], path.read_bytes(),
                                     c.settings.max_upload_mb)
            doc_id = c.ingestion.ingest_sync(upload, owner_id)
            print(f"indexed  {path.name}  ->  {doc_id}")
        except Conflict as exc:
            print(f"skipped  {path.name}  (already indexed: {exc.details.get('document_id')})")


def evaluate(c, top_k: int, include_generation: bool) -> int:
    s = c.settings
    strategies = ["vector", "bm25", "hybrid"] + (["hybrid_rerank"] if c.reranker else [])
    config = {
        "strategies": strategies, "top_k": top_k, "include_generation": include_generation,
        "generation_strategy": strategies[-1], "chunk_size": s.eval_chunk_size, "chunk_overlap": s.eval_chunk_overlap,
        "vector_top_k": s.vector_top_k, "bm25_top_k": s.bm25_top_k, "rrf_k": s.rrf_k,
        "rerank_candidates": s.rerank_candidates, "embedding_model": c.embedder.model_name,
        "reranker_model": c.reranker.model_name if c.reranker else None, "llm_model": c.llm.model if c.llm else None,
    }
    run_id = c.evaluation.create_run(config)
    c.evaluation.execute(run_id)
    from app.database.models import EvaluationRun

    with c.db.session() as db:
        run = db.get(EvaluationRun, run_id)
        if run.status != "completed":
            print(f"run {run_id} {run.status}: {run.error}", file=sys.stderr)
            return 1
        m = run.metrics
    k = m["k"]
    cols = [f"precision@{k}", f"recall@{k}", f"hit_rate@{k}", "mrr", f"ndcg@{k}", "avg_latency_ms"]
    print(f"\nRun {run_id}  corpus={m['corpus']}  questions={m['questions']}")
    print("| Strategy | " + " | ".join(cols) + " |")
    print("|---|" + "---|" * len(cols))
    for strat, agg in m["retrieval"].items():
        print(f"| {strat} | " + " | ".join("—" if agg.get(col) is None else f"{agg[col]:.4f}" if col != "avg_latency_ms" else f"{agg[col]:.1f}" for col in cols) + " |")
    print("\nGeneration:", json.dumps(m["generation"], indent=2))
    print("RAGAS:", json.dumps(m["ragas"], indent=2))
    if m.get("dataset_warnings"):
        print("Dataset warnings (passages not found in any chunk):", m["dataset_warnings"])
    return 0


def relevance_check(c) -> int:
    from app.evaluation.relevance_check import measure
    from app.ingestion.chunker import ChunkingConfig
    from app.retrieval.types import RetrievalMode

    ds = c.evaluation.dataset()
    corpus = c.evaluation.corpus(ds, ChunkingConfig(c.settings.eval_chunk_size, c.settings.eval_chunk_overlap, 1200))
    mode = RetrievalMode.HYBRID_RERANK if c.reranker else RetrievalMode.HYBRID
    generated = {q.id: c.generator.generate(q.question, corpus.retriever.retrieve(q.question, mode)).answer for q in ds.questions}
    print(json.dumps(measure(ds, generated, c.embedder, c.reranker), indent=2))
    return 0


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="fynd")
    sub = p.add_subparsers(dest="cmd", required=True)
    sd = sub.add_parser("seed")
    sd.add_argument("--owner", required=True, help="email of the user who will own the sample documents")
    ev = sub.add_parser("evaluate")
    ev.add_argument("--top-k", type=int, default=5)
    ev.add_argument("--no-generation", action="store_true")
    sub.add_parser("relevance-check")
    args = p.parse_args(argv)
    settings = get_settings()
    configure_logging("WARNING", settings.log_json)
    c = build_container(settings)
    from app.services.auth_service import ensure_admin

    ensure_admin(c)
    c.ingestion.rebuild_bm25()
    if args.cmd == "seed":
        seed(c, args.owner)
        return 0
    if args.cmd == "relevance-check":
        return relevance_check(c)
    return evaluate(c, args.top_k, not args.no_generation)


if __name__ == "__main__":
    raise SystemExit(main())
