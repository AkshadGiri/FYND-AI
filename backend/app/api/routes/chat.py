from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from app.api.deps import get_container, get_current_user
from app.core.auth import Principal
from app.core.exceptions import NotFound
from app.database.models import Conversation
from app.database.schemas import ChatRequest, ChatResponse, ConversationOut, Page
from app.services import chat_service, quotas
from app.services.container import Container

router = APIRouter(prefix="/api/chat", tags=["chat"])


@router.post("/query", response_model=ChatResponse)
def query(req: ChatRequest, user: Principal = Depends(get_current_user), c: Container = Depends(get_container)):
    quotas.consume_question(c, user)
    return chat_service.answer(c, req, user)


@router.post("/stream", response_class=StreamingResponse)
def stream(req: ChatRequest, user: Principal = Depends(get_current_user), c: Container = Depends(get_container)):
    quotas.consume_question(c, user)  # before streaming starts, so the client gets a real 429
    return StreamingResponse(
        chat_service.stream(c, req, user),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/history", response_model=Page[ConversationOut])
def history(
    conversation_id: str | None = None,
    user_id: str | None = Query(None, description="Admins only: another user's history"),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    user: Principal = Depends(get_current_user),
    c: Container = Depends(get_container),
):
    with c.db.session() as s:
        q = select(Conversation).options(selectinload(Conversation.messages))
        if conversation_id:
            conv = s.scalar(q.where(Conversation.id == conversation_id))
            if conv is None or (conv.owner_id != user.id and not user.is_admin):
                raise NotFound("Conversation not found")
            return Page(items=[ConversationOut.model_validate(conv)], total=1, limit=1, offset=0)
        target = user_id if (user_id and user.is_admin) else user.id
        q = q.where(Conversation.owner_id == target)
        total = s.scalar(select(func.count(Conversation.id)).where(Conversation.owner_id == target)) or 0
        convs = s.scalars(q.order_by(Conversation.created_at.desc()).limit(limit).offset(offset)).all()
        return Page(items=[ConversationOut.model_validate(x) for x in convs], total=total, limit=limit, offset=offset)
