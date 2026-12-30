from __future__ import annotations

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_container, get_current_user
from app.core.auth import Principal
from app.core.exceptions import NotFound
from app.database.models import Conversation
from app.database.schemas import ChatRequest, ChatResponse, ConversationOut, ConversationPatch, Page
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
    include_messages: bool = Query(True, description="false returns titles only, for lists"),
    user: Principal = Depends(get_current_user),
    c: Container = Depends(get_container),
):
    with c.db.session() as s:
        q = select(Conversation)
        if conversation_id:
            conv = s.scalar(q.options(selectinload(Conversation.messages)).where(Conversation.id == conversation_id))
            if conv is None or (conv.owner_id != user.id and not user.is_admin):
                raise NotFound("Conversation not found")
            return Page(items=[ConversationOut.model_validate(conv)], total=1, limit=1, offset=0)
        target = user_id if (user_id and user.is_admin) else user.id
        q = q.where(Conversation.owner_id == target)
        total = s.scalar(select(func.count(Conversation.id)).where(Conversation.owner_id == target)) or 0
        if include_messages:
            q = q.options(selectinload(Conversation.messages))
        convs = s.scalars(q.order_by(Conversation.created_at.desc(), Conversation.id).limit(limit).offset(offset)).all()
        items = [ConversationOut.model_validate(x) if include_messages
                 else ConversationOut(id=x.id, title=x.title, created_at=x.created_at) for x in convs]
        return Page(items=items, total=total, limit=limit, offset=offset)


def _own_conversation(s: Session, conversation_id: str, user: Principal) -> Conversation:
    """Owner only, admins included: they can read other people's chats but not change them."""
    conv = s.get(Conversation, conversation_id)
    if conv is None or conv.owner_id != user.id:
        raise NotFound("Conversation not found")
    return conv


@router.patch("/conversations/{conversation_id}", response_model=ConversationOut)
def rename_conversation(conversation_id: str, body: ConversationPatch, user: Principal = Depends(get_current_user),
                        c: Container = Depends(get_container)):
    with c.db.session() as s:
        conv = _own_conversation(s, conversation_id, user)
        conv.title = body.title
        return ConversationOut(id=conv.id, title=conv.title, created_at=conv.created_at)


@router.delete("/conversations/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_conversation(conversation_id: str, user: Principal = Depends(get_current_user), c: Container = Depends(get_container)):
    with c.db.session() as s:
        s.delete(_own_conversation(s, conversation_id, user))
