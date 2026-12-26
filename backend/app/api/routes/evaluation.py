from __future__ import annotations

import csv
import io
import json

from fastapi import APIRouter, BackgroundTasks, Depends, Query, status
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from app.api.deps import get_container, require_admin
from app.core.exceptions import NotFound, ValidationFailed
from app.database.models import EvaluationResult, EvaluationRun
from app.database.schemas import EvaluationRequest, EvaluationRunDetail, EvaluationRunOut, Page
from app.evaluation.comparison import compare_runs
from app.services.container import Container

# the benchmark runs on the shared sample corpus and exposes system configuration: admins only
router = APIRouter(prefix="/api/evaluation", tags=["evaluation"], dependencies=[Depends(require_admin)])


@router.post("/run", response_model=EvaluationRunOut, status_code=status.HTTP_202_ACCEPTED)
def run_evaluation(req: EvaluationRequest, background: BackgroundTasks, c: Container = Depends(get_container)):
    s = c.settings
    chunk_size = req.chunk_size or s.eval_chunk_size
    overlap = req.chunk_overlap if req.chunk_overlap is not None else s.eval_chunk_overlap
    if overlap >= chunk_size:
        raise ValidationFailed("chunk_overlap must be smaller than chunk_size")
    gen_strategy = req.generation_strategy
    if gen_strategy not in req.strategies:
        raise ValidationFailed("generation_strategy must be one of the benchmarked strategies")
    config = {
        "strategies": list(req.strategies), "top_k": req.top_k, "include_generation": req.include_generation,
        "generation_strategy": gen_strategy, "chunk_size": chunk_size, "chunk_overlap": overlap,
        "vector_top_k": s.vector_top_k, "bm25_top_k": s.bm25_top_k, "rrf_k": s.rrf_k,
        "rerank_candidates": s.rerank_candidates, "embedding_model": c.embedder.model_name,
        "reranker_model": c.reranker.model_name if c.reranker else None,
        "llm_model": c.llm.model if c.llm else None,
        "evaluator_model": (s.evaluator_model or s.llm_model) if s.evaluator_configured else None,
    }
    run_id = c.evaluation.create_run(config)
    background.add_task(c.evaluation.execute, run_id)
    with c.db.session() as db:
        return EvaluationRunOut.model_validate(db.get(EvaluationRun, run_id))


@router.get("/runs", response_model=Page[EvaluationRunOut])
def list_runs(limit: int = Query(20, ge=1, le=100), offset: int = Query(0, ge=0), c: Container = Depends(get_container)):
    with c.db.session() as s:
        total = s.scalar(select(func.count(EvaluationRun.id))) or 0
        runs = s.scalars(select(EvaluationRun).order_by(EvaluationRun.created_at.desc()).limit(limit).offset(offset)).all()
        return Page(items=[EvaluationRunOut.model_validate(r) for r in runs], total=total, limit=limit, offset=offset)


@router.get("/compare")
def compare(run_ids: str | None = Query(None, description="Comma-separated run ids; default: latest 5 completed"),
            c: Container = Depends(get_container)):
    with c.db.session() as s:
        if run_ids:
            ids = [x.strip() for x in run_ids.split(",") if x.strip()]
            runs = s.scalars(select(EvaluationRun).where(EvaluationRun.id.in_(ids))).all()
            if len(runs) != len(set(ids)):
                raise NotFound("One or more runs not found")
        else:
            runs = s.scalars(select(EvaluationRun).where(EvaluationRun.status == "completed")
                             .order_by(EvaluationRun.created_at.desc()).limit(5)).all()
        runs = sorted(runs, key=lambda r: r.created_at)
        return compare_runs([{"id": r.id, "created_at": r.created_at.isoformat(), "configuration": r.configuration,
                              "metrics": r.metrics} for r in runs])


@router.get("/dataset")
def dataset(c: Container = Depends(get_container)):
    return c.evaluation.dataset().model_dump()


@router.get("/runs/{run_id}", response_model=EvaluationRunDetail)
def get_run(run_id: str, strategy: str | None = None, c: Container = Depends(get_container)):
    with c.db.session() as s:
        run = s.scalar(select(EvaluationRun).options(selectinload(EvaluationRun.results)).where(EvaluationRun.id == run_id))
        if run is None:
            raise NotFound("Evaluation run not found")
        detail = EvaluationRunDetail.model_validate(run)
        if strategy:
            detail.results = [r for r in detail.results if r.strategy == strategy]
        detail.results.sort(key=lambda r: (r.strategy, r.question_id))
        return detail


@router.get("/runs/{run_id}/export")
def export_run(run_id: str, format: str = Query("json", pattern="^(json|csv)$"), c: Container = Depends(get_container)):
    with c.db.session() as s:
        run = s.get(EvaluationRun, run_id)
        if run is None:
            raise NotFound("Evaluation run not found")
        results = s.scalars(select(EvaluationResult).where(EvaluationResult.evaluation_run_id == run_id)
                            .order_by(EvaluationResult.strategy, EvaluationResult.question_id)).all()
        if format == "json":
            body = json.dumps({
                "run": EvaluationRunOut.model_validate(run).model_dump(mode="json"),
                "results": [{"question_id": r.question_id, "strategy": r.strategy, "question": r.question,
                             "retrieval_metrics": r.retrieval_metrics, "ragas_metrics": r.ragas_metrics,
                             "generated_answer": r.generated_answer,
                             "retrieved_chunk_ids": [x["chunk_id"] for x in r.retrieved_chunks]} for r in results],
            }, indent=2, default=str)
            return Response(body, media_type="application/json",
                            headers={"Content-Disposition": f'attachment; filename="fynd-eval-{run_id}.json"'})
        k = run.configuration.get("top_k", 5)
        cols = ["question_id", "strategy", "query_type", f"precision@{k}", f"recall@{k}", f"hit_rate@{k}", "mrr",
                f"ndcg@{k}", "latency_ms", "context_precision", "context_recall", "faithfulness", "answer_relevancy",
                "answer_status", "question"]
        buf = io.StringIO()
        w = csv.DictWriter(buf, fieldnames=cols, extrasaction="ignore")
        w.writeheader()
        for r in results:
            w.writerow({"question_id": r.question_id, "strategy": r.strategy, "question": r.question,
                        **r.retrieval_metrics, **r.ragas_metrics})
        return Response(buf.getvalue(), media_type="text/csv",
                        headers={"Content-Disposition": f'attachment; filename="fynd-eval-{run_id}.csv"'})
