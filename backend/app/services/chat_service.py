"""Chat orchestration shared by the blocking and streaming endpoints."""

from __future__ import annotations

import json
import time
from typing import Iterator

from app.core.auth import Principal
from app.core.exceptions import NotFound
from app.core.logging import get_logger
from app.database.models import Conversation, Message
from app.database.schemas import ChatRequest
from app.generation.answer_generator import AnswerResult
from app.retrieval.types import RetrievalMode, RetrievalTrace
from app.services.container import Container

log = get_logger(__name__)


def run_retrieval(c: Container, req, user: Principal) -> RetrievalTrace:
    c.ingestion.sync_bm25_if_stale()
    mode = RetrievalMode(req.mode or c.settings.default_retrieval_mode)
    if mode == RetrievalMode.HYBRID_RERANK and c.reranker is None:
        mode = RetrievalMode.HYBRID
    params = c.retriever.params.override(
        vector_top_k=req.vector_top_k, bm25_top_k=req.bm25_top_k, rrf_k=req.rrf_k,
        rerank_candidates=req.rerank_candidates, final_top_k=req.final_top_k,
    )
    # retrieval is always scoped to the caller's own documents (admins included)
    return c.retriever.retrieve(req.query, mode, params, req.document_ids or None, owner_id=user.id)


def _ensure_conversation(c: Container, conversation_id: str | None, question: str, user: Principal) -> str:
    with c.db.session() as s:
        if conversation_id:
            conv = s.get(Conversation, conversation_id)
            if conv is None or conv.owner_id != user.id:
                raise NotFound("Conversation not found")
            return conversation_id
        conv = Conversation(title=question[:120], owner_id=user.id)
        s.add(conv)
        s.flush()
        return conv.id


def _persist(c: Container, conv_id: str, question: str, trace: RetrievalTrace, res: AnswerResult, timings: dict) -> str:
    with c.db.session() as s:
        s.add(Message(conversation_id=conv_id, role="user", content=question))
        s.flush()
        msg = Message(
            conversation_id=conv_id, role="assistant", content=res.answer, citations=res.citations,
            validation_status=res.status,
            validation={**(res.validation or {}), "warning": res.warning, "attempts": res.attempts,
                        "generation_mode": res.mode, "usage": res.usage, "timings_ms": timings},
            trace=trace.to_dict(), retrieval_latency_ms=trace.timings_ms.get("retrieval_total"),
            generation_latency_ms=res.generation_ms,
        )
        s.add(msg)
        s.flush()
        return msg.id


def _timings(trace: RetrievalTrace, res: AnswerResult, started: float) -> dict:
    return {**trace.timings_ms, "llm_generation": res.generation_ms, "citation_validation": res.validation_ms,
            "total": round((time.perf_counter() - started) * 1000, 2)}


def answer(c: Container, req: ChatRequest, user: Principal) -> dict:
    started = time.perf_counter()
    conv_id = _ensure_conversation(c, req.conversation_id, req.query, user)
    trace = run_retrieval(c, req, user)
    res = c.generator.generate(req.query, trace)
    timings = _timings(trace, res, started)
    msg_id = _persist(c, conv_id, req.query, trace, res, timings)
    log.info("chat answered", extra={"conversation_id": conv_id, "status": res.status, "timings": timings})
    return {
        "conversation_id": conv_id, "message_id": msg_id, "answer": res.answer, "status": res.status,
        "generation_mode": res.mode, "warning": res.warning, "citations": res.citations,
        "validation": res.validation, "attempts": res.attempts, "usage": res.usage,
        "timings_ms": timings, "retrieval": trace.to_dict(),
    }


def _sse(event: str, data) -> str:
    return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


def stream(c: Container, req: ChatRequest, user: Principal) -> Iterator[str]:
    """Server-sent events: meta, retrieval, sources, token*, validating, final | error."""
    started = time.perf_counter()
    try:
        conv_id = _ensure_conversation(c, req.conversation_id, req.query, user)
        yield _sse("meta", {"conversation_id": conv_id})
        trace = run_retrieval(c, req, user)
        yield _sse("retrieval", trace.to_dict())
        for kind, payload in c.generator.stream(req.query, trace):
            if kind == "final":
                res: AnswerResult = payload  # type: ignore[assignment]
                timings = _timings(trace, res, started)
                msg_id = _persist(c, conv_id, req.query, trace, res, timings)
                yield _sse("final", {
                    "conversation_id": conv_id, "message_id": msg_id, "answer": res.answer, "status": res.status,
                    "generation_mode": res.mode, "warning": res.warning, "citations": res.citations,
                    "validation": res.validation, "attempts": res.attempts, "usage": res.usage, "timings_ms": timings,
                })
            elif kind == "token":
                yield _sse("token", {"delta": payload})
            else:
                yield _sse(kind, payload)
    except Exception as exc:
        log.exception("stream failed")
        yield _sse("error", {"message": getattr(exc, "message", None) or "Generation failed", "type": type(exc).__name__})
