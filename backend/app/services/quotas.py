"""Per-user limits on documents, stored bytes and questions per day. 0 disables a limit; admins are exempt."""

from __future__ import annotations

from datetime import datetime, time, timedelta, timezone

from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.auth import Principal
from app.core.config import Settings
from app.core.exceptions import QuotaExceeded
from app.database.models import DailyUsage, Document, User
from app.services.container import Container

MB = 1024 * 1024


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def usage(s: Session, user_id: str) -> tuple[int, int]:
    """Documents and bytes the user has stored."""
    count, used = s.execute(select(func.count(Document.id), func.coalesce(func.sum(Document.file_size), 0))
                            .where(Document.owner_id == user_id)).one()
    return count, int(used)


def check_upload(s: Session, settings: Settings, user_id: str, new_bytes: int) -> None:
    """Call in the transaction that inserts the document: the row lock stops parallel uploads overshooting."""
    s.execute(select(User.id).where(User.id == user_id).with_for_update())
    count, used = usage(s, user_id)
    max_docs, max_mb = settings.max_documents_per_user, settings.max_storage_mb_per_user
    if max_docs and count >= max_docs:
        raise QuotaExceeded(f"You have reached the limit of {max_docs} documents. Delete one to upload another.",
                            details={"limit": max_docs, "used": count})
    if max_mb and used + new_bytes > max_mb * MB:
        raise QuotaExceeded(f"This file ({new_bytes / MB:.1f} MB) would take you over your {max_mb} MB storage limit "
                            f"({used / MB:.1f} MB used). Delete documents to free space.",
                            details={"limit_bytes": max_mb * MB, "used_bytes": used})


def consume_question(c: Container, user: Principal) -> None:
    """Count a question before answering it, so stopped replies and deleted conversations still count."""
    limit = c.settings.max_questions_per_day
    if not limit or user.is_admin:
        return
    now = _utcnow()
    today = now.date()
    # one conditional UPDATE is atomic, so parallel questions cannot pass the limit together
    bump = (update(DailyUsage).where(DailyUsage.user_id == user.id, DailyUsage.day == today, DailyUsage.questions < limit)
            .values(questions=DailyUsage.questions + 1).execution_options(synchronize_session=False))
    with c.db.session() as s:
        if s.execute(bump).rowcount:
            return
        first_today = s.get(DailyUsage, (user.id, today)) is None
    if first_today:
        try:
            with c.db.session() as s:
                s.execute(delete(DailyUsage).where(DailyUsage.user_id == user.id, DailyUsage.day < today))
                s.add(DailyUsage(user_id=user.id, day=today, questions=1))
            return
        except IntegrityError:  # another request created today's row first
            with c.db.session() as s:
                if s.execute(bump).rowcount:
                    return
    midnight = datetime.combine(today + timedelta(days=1), time.min, timezone.utc)
    raise QuotaExceeded(f"You have reached the limit of {limit} questions per day. It resets at 00:00 UTC.", status_code=429,
                        details={"limit": limit}, retry_after=int((midnight - now).total_seconds()) + 1)
