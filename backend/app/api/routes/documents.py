from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Depends, File, Query, Response, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_container, get_current_user
from app.core.auth import Principal
from app.core.exceptions import NotFound
from app.core.security import ALLOWED_TYPES, validate_upload
from app.database.models import Document
from app.database.schemas import DocumentDetail, DocumentOut, Page, UploadLimits, UploadResponse
from app.services import quotas
from app.services.container import Container

router = APIRouter(prefix="/api/documents", tags=["documents"])


def owned_document(s: Session, document_id: str, user: Principal, *, with_chunks: bool = False) -> Document:
    """Owner or admin only. Anything else is a 404, so ids of other users' documents are not confirmed."""
    q = select(Document).where(Document.id == document_id)
    if with_chunks:
        q = q.options(selectinload(Document.chunks))
    doc = s.scalar(q)
    if doc is None or (doc.owner_id != user.id and not user.is_admin):
        raise NotFound("Document not found")
    return doc


@router.post("/upload", response_model=UploadResponse, status_code=status.HTTP_202_ACCEPTED)
async def upload_document(background: BackgroundTasks, file: UploadFile = File(...),
                          user: Principal = Depends(get_current_user), c: Container = Depends(get_container)):
    limit = c.settings.max_upload_mb * 1024 * 1024
    data = await file.read(limit + 1)
    upload = validate_upload(file.filename, file.content_type, data, c.settings.max_upload_mb)
    check = None if user.is_admin else lambda s: quotas.check_upload(s, c.settings, user.id, len(upload.data))
    doc = await run_in_threadpool(c.ingestion.register, upload, user.id, check)
    background.add_task(c.ingestion.process, doc.id)  # parsing/embedding never blocks the request
    return UploadResponse(document=DocumentOut.model_validate(doc), message="Upload accepted; ingestion queued")


@router.get("", response_model=Page[DocumentOut])
def list_documents(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    status_filter: str | None = Query(None, alias="status"),
    owner_id: str | None = Query(None, description="Admins only: list another user's documents"),
    user: Principal = Depends(get_current_user),
    c: Container = Depends(get_container),
):
    with c.db.session() as s:
        target = owner_id if (owner_id and user.is_admin) else user.id
        q = select(Document).where(Document.owner_id == target)
        if status_filter:
            q = q.where(Document.ingestion_status == status_filter)
        total = s.scalar(select(func.count()).select_from(q.subquery()))
        docs = s.scalars(q.order_by(Document.created_at.desc()).limit(limit).offset(offset)).all()
        return Page(items=[DocumentOut.model_validate(d) for d in docs], total=total or 0, limit=limit, offset=offset)


@router.get("/limits", response_model=UploadLimits)
def upload_limits(user: Principal = Depends(get_current_user), c: Container = Depends(get_container)):
    with c.db.session() as s:
        count, used = quotas.usage(s, user.id)
    st = c.settings
    return UploadLimits(
        max_upload_mb=st.max_upload_mb, allowed_types=list(ALLOWED_TYPES), documents_used=count, bytes_used=used,
        max_documents=None if user.is_admin else st.max_documents_per_user or None,
        max_bytes=None if user.is_admin else st.max_storage_mb_per_user * quotas.MB or None,
    )


@router.get("/{document_id}", response_model=DocumentDetail)
def get_document(document_id: str, user: Principal = Depends(get_current_user), c: Container = Depends(get_container)):
    with c.db.session() as s:
        return DocumentDetail.model_validate(owned_document(s, document_id, user, with_chunks=True))


@router.delete("/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_document(document_id: str, user: Principal = Depends(get_current_user), c: Container = Depends(get_container)):
    with c.db.session() as s:
        owned_document(s, document_id, user)
    c.ingestion.delete(document_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{document_id}/reindex", response_model=DocumentOut, status_code=status.HTTP_202_ACCEPTED)
def reindex_document(document_id: str, background: BackgroundTasks, user: Principal = Depends(get_current_user),
                     c: Container = Depends(get_container)):
    with c.db.session() as s:
        owned_document(s, document_id, user)
    c.ingestion.mark_for_reindex(document_id)
    background.add_task(c.ingestion.process, document_id)
    with c.db.session() as s:
        return DocumentOut.model_validate(s.get(Document, document_id))
