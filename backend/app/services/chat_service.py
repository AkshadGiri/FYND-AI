"""Chat orchestration shared by the blocking and streaming endpoints."""

from __future__ import annotations

import json
import time
from typing import Iterator

from sqlalchemy import select

from app.core.auth import Principal
from app.core.exceptions import NotFound
from app.core.logging import get_logger
from app.database.models import Conversation, Message
from app.database.schemas import ChatRequest
from app.generation.answer_generator import AnswerResult, merge_usage
from app.generation.followups import MAX_TURNS, Turn, contextualise
from app.retrieval.types import RetrievalMode, RetrievalTrace
from app.services.container import Container

log = get_logger(__name__)


def run_retrieval(c: Container, req, user: Principal, query: str | None = None) -> RetrievalTrace:
    c.ingestion.sync_bm25_if_stale()
    mode = RetrievalMode(req.mode or c.settings.default_retrieval_mode)
    if mode == RetrievalMode.HYBRID_RERANK and c.reranker is None:
        mode = RetrievalMode.HYBRID
    params = c.retriever.params.override(
        vector_top_k=req.vector_top_k, bm25_top_k=req.bm25_top_k, rrf_k=req.rrf_k,
        rerank_candidates=req.rerank_candidates, final_top_k=req.final_top_k,
    )
    # retrieval is always scoped to the caller's own documents (admins included)
    return c.retriever.retrieve(query or req.query, mode, params, req.document_ids or None, owner_id=user.id)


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


def _recent_turns(c: Container, conv_id: str) -> list[Turn]:
    """The last few answered questions. Callers have already checked that the user owns the conversation."""
    with c.db.session() as s:
        rows = s.execute(select(Message.role, Message.content, Message.trace).where(Message.conversation_id == conv_id)
                         .order_by(Message.created_at.desc()).limit(2 * MAX_TURNS)).all()[::-1]
    return [Turn((a.trace or {}).get("query") or q.content, a.content)
            for q, a in zip(rows, rows[1:]) if q.role == "user" and a.role == "assistant"]


def _retrieve_in_context(c: Container, req: ChatRequest, conv_id: str, user: Principal) -> tuple[RetrievalTrace, dict]:
    """Resolve a follow-up against its conversation, then retrieve. Returns the trace and the rewrite's token usage."""
    t0 = time.perf_counter()
    ctx = contextualise(req.query, _recent_turns(c, conv_id) if req.conversation_id else [], c.generator.llm)
    ms = round((time.perf_counter() - t0) * 1000, 2)
    trace = run_retrieval(c, req, user, ctx.query)
    trace.original_query, trace.rewrite = req.query, ctx.method
    if req.conversation_id:
        trace.timings_ms = {"query_rewrite": ms, **trace.timings_ms}
    return trace, ctx.usage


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
    trace, usage = _retrieve_in_context(c, req, conv_id, user)
    res = c.generator.generate(trace.query, trace)
    merge_usage(res.usage, usage)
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
        trace, usage = _retrieve_in_context(c, req, conv_id, user)
        yield _sse("retrieval", trace.to_dict())
        for kind, payload in c.generator.stream(trace.query, trace):
            if kind == "final":
                res: AnswerResult = payload  # type: ignore[assignment]
                merge_usage(res.usage, usage)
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
