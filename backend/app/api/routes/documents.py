from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Depends, File, Query, Response, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from app.api.deps import get_container
from app.core.exceptions import NotFound
from app.core.security import validate_upload
from app.database.models import Document
from app.database.schemas import DocumentDetail, DocumentOut, Page, UploadResponse
from app.services.container import Container

router = APIRouter(prefix="/api/documents", tags=["documents"])


@router.post("/upload", response_model=UploadResponse, status_code=status.HTTP_202_ACCEPTED)
async def upload_document(background: BackgroundTasks, file: UploadFile = File(...), c: Container = Depends(get_container)):
    limit = c.settings.max_upload_mb * 1024 * 1024
    data = await file.read(limit + 1)
    upload = validate_upload(file.filename, file.content_type, data, c.settings.max_upload_mb)
    doc = await run_in_threadpool(c.ingestion.register, upload)
    background.add_task(c.ingestion.process, doc.id)  # parsing/embedding never blocks the request
    return UploadResponse(document=DocumentOut.model_validate(doc), message="Upload accepted; ingestion queued")


@router.get("", response_model=Page[DocumentOut])
def list_documents(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    status_filter: str | None = Query(None, alias="status"),
    c: Container = Depends(get_container),
):
    with c.db.session() as s:
        q = select(Document)
        if status_filter:
            q = q.where(Document.ingestion_status == status_filter)
        total = s.scalar(select(func.count()).select_from(q.subquery()))
        docs = s.scalars(q.order_by(Document.created_at.desc()).limit(limit).offset(offset)).all()
        return Page(items=[DocumentOut.model_validate(d) for d in docs], total=total or 0, limit=limit, offset=offset)


@router.get("/{document_id}", response_model=DocumentDetail)
def get_document(document_id: str, c: Container = Depends(get_container)):
    with c.db.session() as s:
        doc = s.scalar(select(Document).options(selectinload(Document.chunks)).where(Document.id == document_id))
        if doc is None:
            raise NotFound("Document not found")
        return DocumentDetail.model_validate(doc)


@router.delete("/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_document(document_id: str, c: Container = Depends(get_container)):
    c.ingestion.delete(document_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{document_id}/reindex", response_model=DocumentOut, status_code=status.HTTP_202_ACCEPTED)
def reindex_document(document_id: str, background: BackgroundTasks, c: Container = Depends(get_container)):
    c.ingestion.mark_for_reindex(document_id)
    background.add_task(c.ingestion.process, document_id)
    with c.db.session() as s:
        return DocumentOut.model_validate(s.get(Document, document_id))
