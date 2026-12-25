from __future__ import annotations

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse, Response
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from sqlalchemy import func, select, text

from app.api.deps import get_container
from app.core.metrics import REGISTRY, latency_tracker
from app.database.models import Conversation, Document, DocumentChunk, EvaluationRun, Message
from app.services.container import Container

router = APIRouter(tags=["system"])


@router.get("/api/health")
def health():
    return {"status": "ok"}


@router.get("/api/health/ready")
def ready(c: Container = Depends(get_container)):
    checks: dict = {}
    ok = True
    try:
        with c.db.session() as s:
            s.execute(text("SELECT 1"))
        checks["database"] = "ok"
    except Exception as exc:
        ok, checks["database"] = False, f"error: {type(exc).__name__}"
    try:
        c.store.ping()
        checks["qdrant"] = "ok"
    except Exception as exc:
        ok, checks["qdrant"] = False, f"error: {type(exc).__name__}"
    checks["bm25_chunks"] = len(c.bm25)
    checks["llm"] = "configured" if c.llm else "not configured (extractive mode)"
    checks["reranker"] = c.reranker.model_name if c.reranker else "disabled"
    checks["evaluator"] = "configured" if c.settings.evaluator_configured else "not configured (RAGAS skipped)"
    return JSONResponse({"status": "ready" if ok else "not_ready", "checks": checks}, status_code=200 if ok else 503)


@router.get("/api/metrics")
def prometheus_metrics():
    return Response(generate_latest(REGISTRY), media_type=CONTENT_TYPE_LATEST)


@router.get("/api/stats")
def stats(c: Container = Depends(get_container)):
    """Dashboard summary: corpus size, usage, latency averages and the latest evaluation run."""
    with c.db.session() as s:
        docs = s.scalar(select(func.count(Document.id))) or 0
        chunks = s.scalar(select(func.count(DocumentChunk.id))) or 0
        questions = s.scalar(select(func.count(Message.id)).where(Message.role == "user")) or 0
        conversations = s.scalar(select(func.count(Conversation.id))) or 0
        avg_ret = s.scalar(select(func.avg(Message.retrieval_latency_ms)).where(Message.role == "assistant"))
        avg_gen = s.scalar(select(func.avg(Message.generation_latency_ms)).where(Message.role == "assistant"))
        statuses = dict(s.execute(select(Message.validation_status, func.count()).where(Message.role == "assistant")
                                  .group_by(Message.validation_status)).all())
        latest = s.scalar(select(EvaluationRun).where(EvaluationRun.status == "completed")
                          .order_by(EvaluationRun.created_at.desc()).limit(1))
        latest_out = None
        if latest:
            latest_out = {"id": latest.id, "created_at": latest.created_at.isoformat(), "metrics": latest.metrics,
                          "configuration": latest.configuration}
    return {
        "documents": docs, "chunks": chunks, "questions": questions, "conversations": conversations,
        "avg_retrieval_latency_ms": round(avg_ret, 2) if avg_ret is not None else None,
        "avg_generation_latency_ms": round(avg_gen, 2) if avg_gen is not None else None,
        "validation_statuses": statuses,
        "stage_latency_ms": latency_tracker.averages(),
        "latest_evaluation": latest_out,
        "config": c.settings.public_retrieval_config(),
        "llm_configured": c.llm is not None,
    }
