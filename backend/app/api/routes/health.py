from __future__ import annotations

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse, Response
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from sqlalchemy import func, select, text

from app.api.deps import get_container, get_current_user, require_admin
from app.core.auth import Principal
from app.core.metrics import REGISTRY, latency_tracker
from app.database.models import Conversation, Document, DocumentChunk, EvaluationRun, Message
from app.services.container import Container

router = APIRouter(tags=["system"])


@router.get("/api/health")
def health():
    return {"status": "ok"}


@router.get("/api/health/ready")
def ready(c: Container = Depends(get_container)):
    """Public readiness probe: only up/down per dependency, no configuration details."""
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
        checks["vector_store"] = "ok"
    except Exception as exc:
        ok, checks["vector_store"] = False, f"error: {type(exc).__name__}"
    return JSONResponse({"status": "ready" if ok else "not_ready", "checks": checks}, status_code=200 if ok else 503)


@router.get("/api/metrics", dependencies=[Depends(require_admin)])
def prometheus_metrics():
    return Response(generate_latest(REGISTRY), media_type=CONTENT_TYPE_LATEST)


@router.get("/api/stats")
def stats(user: Principal = Depends(get_current_user), c: Container = Depends(get_container)):
    """Dashboard summary for the caller's own data (latest evaluation and system details for admins only)."""
    with c.db.session() as s:
        own_docs = Document.owner_id == user.id
        own_conv = Conversation.owner_id == user.id
        docs = s.scalar(select(func.count(Document.id)).where(own_docs)) or 0
        chunks = s.scalar(select(func.count(DocumentChunk.id)).join(Document).where(own_docs)) or 0
        msgs = select(Message).join(Conversation).where(own_conv)
        questions = s.scalar(select(func.count()).select_from(msgs.where(Message.role == "user").subquery())) or 0
        conversations = s.scalar(select(func.count(Conversation.id)).where(own_conv)) or 0
        assistant = select(Message.retrieval_latency_ms, Message.generation_latency_ms, Message.validation_status) \
            .join(Conversation).where(own_conv, Message.role == "assistant").subquery()
        avg_ret = s.scalar(select(func.avg(assistant.c.retrieval_latency_ms)))
        avg_gen = s.scalar(select(func.avg(assistant.c.generation_latency_ms)))
        statuses = dict(s.execute(select(assistant.c.validation_status, func.count()).group_by(assistant.c.validation_status)).all())
        latest_out = None
        if user.is_admin:
            latest = s.scalar(select(EvaluationRun).where(EvaluationRun.status == "completed")
                              .order_by(EvaluationRun.created_at.desc()).limit(1))
            if latest:
                latest_out = {"id": latest.id, "created_at": latest.created_at.isoformat(), "metrics": latest.metrics,
                              "configuration": latest.configuration}
    return {
        "documents": docs, "chunks": chunks, "questions": questions, "conversations": conversations,
        "avg_retrieval_latency_ms": round(avg_ret, 2) if avg_ret is not None else None,
        "avg_generation_latency_ms": round(avg_gen, 2) if avg_gen is not None else None,
        "validation_statuses": statuses,
        "stage_latency_ms": latency_tracker.averages() if user.is_admin else {},
        "latest_evaluation": latest_out,
        "config": c.settings.public_retrieval_config() if user.is_admin else {},
        "llm_configured": c.llm is not None,
        "is_admin": user.is_admin,
    }
