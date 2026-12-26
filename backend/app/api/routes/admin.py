"""Administrator API: every user, their activity, documents and chat history, plus system-wide stats.

Every route requires role=admin. Admin actions are logged with the acting admin's id.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import func, or_, select

from app.api.deps import get_container, require_admin
from app.core.auth import Principal
from app.core.exceptions import NotFound, ValidationFailed
from app.core.logging import get_logger
from app.core.metrics import latency_tracker
from app.database.models import Conversation, Document, DocumentChunk, EvaluationRun, Message, User
from app.database.schemas import Page
from app.services.auth_service import user_out
from app.services.container import Container

router = APIRouter(prefix="/api/admin", tags=["admin"], dependencies=[Depends(require_admin)])
log = get_logger(__name__)


class UserPatch(BaseModel):
    is_active: bool | None = None
    role: str | None = None


def _activity(s, user_ids: list[str]) -> dict[str, dict]:
    docs = dict(s.execute(select(Document.owner_id, func.count(Document.id))
                          .where(Document.owner_id.in_(user_ids)).group_by(Document.owner_id)).all())
    convs = dict(s.execute(select(Conversation.owner_id, func.count(Conversation.id))
                           .where(Conversation.owner_id.in_(user_ids)).group_by(Conversation.owner_id)).all())
    qs = dict(s.execute(select(Conversation.owner_id, func.count(Message.id)).join(Message)
                        .where(Conversation.owner_id.in_(user_ids), Message.role == "user")
                        .group_by(Conversation.owner_id)).all())
    last = dict(s.execute(select(Conversation.owner_id, func.max(Message.created_at)).join(Message)
                          .where(Conversation.owner_id.in_(user_ids)).group_by(Conversation.owner_id)).all())
    return {u: {"documents": docs.get(u, 0), "conversations": convs.get(u, 0), "questions": qs.get(u, 0),
                "last_activity_at": last.get(u)} for u in user_ids}


@router.get("/users")
def list_users(q: str | None = None, limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
               c: Container = Depends(get_container)):
    with c.db.session() as s:
        stmt = select(User)
        if q:
            like = f"%{q.lower()}%"
            stmt = stmt.where(or_(func.lower(User.email).like(like), func.lower(User.name).like(like)))
        total = s.scalar(select(func.count()).select_from(stmt.subquery())) or 0
        users = s.scalars(stmt.order_by(User.created_at.desc()).limit(limit).offset(offset)).all()
        act = _activity(s, [u.id for u in users])
        return Page(items=[{**user_out(u), **act[u.id]} for u in users], total=total, limit=limit, offset=offset)


@router.get("/users/{user_id}")
def get_user(user_id: str, c: Container = Depends(get_container)):
    with c.db.session() as s:
        u = s.get(User, user_id)
        if u is None:
            raise NotFound("User not found")
        return {**user_out(u), **_activity(s, [u.id])[u.id]}


@router.patch("/users/{user_id}")
def update_user(user_id: str, body: UserPatch, admin: Principal = Depends(require_admin), c: Container = Depends(get_container)):
    if user_id == admin.id and (body.is_active is False or (body.role and body.role != "admin")):
        raise ValidationFailed("You cannot disable or demote your own account")
    if body.role is not None and body.role not in ("user", "admin"):
        raise ValidationFailed("role must be 'user' or 'admin'")
    with c.db.session() as s:
        u = s.get(User, user_id)
        if u is None:
            raise NotFound("User not found")
        if body.is_active is not None:
            u.is_active = body.is_active
            if not body.is_active:
                u.token_version += 1  # sign the user out everywhere immediately
        if body.role is not None:
            u.role = body.role
            u.token_version += 1
        log.info("admin updated user", extra={"admin_id": admin.id, "target_user_id": user_id,
                                               "changes": body.model_dump(exclude_none=True)})
        return user_out(u)


@router.get("/stats")
def system_stats(c: Container = Depends(get_container)):
    with c.db.session() as s:
        statuses = dict(s.execute(select(Message.validation_status, func.count()).where(Message.role == "assistant")
                                  .group_by(Message.validation_status)).all())
        latest = s.scalar(select(EvaluationRun).where(EvaluationRun.status == "completed")
                          .order_by(EvaluationRun.created_at.desc()).limit(1))
        return {
            "users": s.scalar(select(func.count(User.id))) or 0,
            "active_users": s.scalar(select(func.count(User.id)).where(User.is_active.is_(True))) or 0,
            "documents": s.scalar(select(func.count(Document.id))) or 0,
            "chunks": s.scalar(select(func.count(DocumentChunk.id))) or 0,
            "conversations": s.scalar(select(func.count(Conversation.id))) or 0,
            "questions": s.scalar(select(func.count(Message.id)).where(Message.role == "user")) or 0,
            "avg_retrieval_latency_ms": s.scalar(select(func.avg(Message.retrieval_latency_ms)).where(Message.role == "assistant")),
            "avg_generation_latency_ms": s.scalar(select(func.avg(Message.generation_latency_ms)).where(Message.role == "assistant")),
            "validation_statuses": statuses,
            "stage_latency_ms": latency_tracker.averages(),
            "latest_evaluation": ({"id": latest.id, "created_at": latest.created_at.isoformat(), "metrics": latest.metrics,
                                   "configuration": latest.configuration} if latest else None),
            "config": c.settings.public_retrieval_config(),
            "llm_configured": c.llm is not None,
        }
