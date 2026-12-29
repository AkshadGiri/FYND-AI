"""Ingestion orchestration: validate -> store -> parse -> chunk -> embed -> index.

Three stores must stay consistent: PostgreSQL (source of truth for chunks),
Qdrant (vectors) and the in-memory BM25 index (derived, rebuildable).
"""

from __future__ import annotations

import hashlib
import time
import uuid
from collections.abc import Callable
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.exceptions import Conflict, NotFound
from app.core.logging import get_logger
from app.core.metrics import Timer
from app.core.security import ValidatedUpload
from app.database.models import Document, DocumentChunk
from app.database.session import Database
from app.ingestion.chunker import ChunkingConfig, chunk_document
from app.ingestion.parser import parse_document
from app.retrieval.bm25_search import BM25Index
from app.retrieval.embeddings import Embedder
from app.retrieval.types import ChunkRecord
from app.vectorstore.qdrant_client import QdrantVectorStore

log = get_logger(__name__)


def file_sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def chunk_uuid(document_id: str, index: int) -> str:
    """Deterministic chunk ids: the same document always yields the same chunk ids."""
    return str(uuid.uuid5(uuid.UUID(document_id), f"chunk-{index}"))


def to_record(c: DocumentChunk, document_name: str) -> ChunkRecord:
    return ChunkRecord(c.id, c.document_id, document_name, c.content, c.chunk_index, c.page_number, c.chunk_metadata or {})


class IngestionService:
    def __init__(
        self,
        db: Database,
        store: QdrantVectorStore,
        bm25: BM25Index,
        embedder: Embedder,
        chunking: ChunkingConfig,
        upload_dir: Path,
    ) -> None:
        self.db, self.store, self.bm25, self.embedder = db, store, bm25, embedder
        self.chunking = chunking
        self.upload_dir = Path(upload_dir)
        self.upload_dir.mkdir(parents=True, exist_ok=True)
        self._last_sync = float("-inf")

    # ------------------------------------------------------------------ register
    def register(self, upload: ValidatedUpload, owner_id: str | None = None,
                 check: Callable[[Session], None] | None = None) -> Document:
        """Store the upload. `check` runs in the same transaction and raises to refuse it (quotas)."""
        digest = file_sha256(upload.data)
        with self.db.session() as s:
            # duplicates are checked per owner only, so the check never reveals another user's files
            existing = s.scalar(select(Document).where(Document.file_hash == digest, Document.owner_id == owner_id))
            if existing:
                raise Conflict(
                    f"Duplicate document: identical content already uploaded as '{existing.filename}'",
                    details={"document_id": existing.id},
                )
            if check:
                check(s)
            # original bytes live in the database (hosts like Render's free tier wipe local disk on restart);
            # user-supplied filenames are never used as filesystem paths
            doc = Document(owner_id=owner_id, filename=upload.filename, file_type=upload.file_type, file_hash=digest,
                           file_size=len(upload.data), file_data=upload.data, ingestion_status="pending")
            s.add(doc)
            s.flush()
        return doc

    # ------------------------------------------------------------------ process
    def process(self, document_id: str) -> None:
        timer = Timer()
        with self.db.session() as s:
            doc = s.get(Document, document_id)
            if doc is None:
                return
            doc.ingestion_status, doc.ingestion_error = "processing", None
            filename, file_type, path, owner_id = doc.filename, doc.file_type, doc.storage_path, doc.owner_id
            data = doc.file_data
        try:
            if data is None:  # documents uploaded before file bytes were stored in the database
                data = Path(path).read_bytes()
            with timer.stage("parse"):
                parsed = parse_document(data, file_type)
            with timer.stage("chunk"):
                pieces = chunk_document(parsed, self.chunking)
            records = [
                ChunkRecord(chunk_uuid(document_id, p.chunk_index), document_id, filename, p.content,
                            p.chunk_index, p.page_number,
                            {**p.metadata, "token_count": p.token_count, "owner_id": owner_id})
                for p in pieces
            ]
            with timer.stage("embed_documents"):
                vectors = self.embedder.embed_documents([r.content for r in records])
            # clear any previous index state (reindex path) before writing
            self.store.delete_document(document_id)
            self.bm25.remove_document(document_id)
            with timer.stage("qdrant_upsert"):
                self.store.upsert(records, vectors)
            with self.db.session() as s:
                doc = s.get(Document, document_id)
                for old in list(doc.chunks):
                    s.delete(old)
                s.flush()
                for r, p in zip(records, pieces):
                    s.add(DocumentChunk(id=r.chunk_id, document_id=document_id, chunk_index=r.chunk_index,
                                        content=r.content, page_number=r.page_number, token_count=p.token_count,
                                        chunk_metadata=r.metadata))
                doc.total_chunks = len(records)
                doc.total_pages = parsed.metadata.get("page_count")
                doc.doc_metadata = {**parsed.metadata, "chunking": vars(self.chunking).copy(),
                                    "embedding_model": self.embedder.model_name, "timings_ms": timer.timings}
                doc.ingestion_status = "indexed"
            self.bm25.add(records)
            log.info("document indexed", extra={"document_id": document_id, "chunks": len(records), "timings": timer.timings})
        except Exception as exc:
            log.exception("ingestion failed", extra={"document_id": document_id})
            # roll back partial index writes so no store holds orphaned chunks
            try:
                self.store.delete_document(document_id)
            except Exception:
                log.exception("qdrant cleanup failed")
            self.bm25.remove_document(document_id)
            with self.db.session() as s:
                doc = s.get(Document, document_id)
                if doc:
                    doc.ingestion_status = "failed"
                    doc.ingestion_error = getattr(exc, "message", None) or str(exc)

    def ingest_sync(self, upload: ValidatedUpload, owner_id: str | None = None) -> str:
        doc = self.register(upload, owner_id)
        self.process(doc.id)
        return doc.id

    # ------------------------------------------------------------------ manage
    def mark_for_reindex(self, document_id: str) -> None:
        with self.db.session() as s:
            doc = s.get(Document, document_id)
            if doc is None:
                raise NotFound("Document not found")
            if doc.ingestion_status == "processing":
                raise Conflict("Document is currently being processed")
            doc.ingestion_status = "pending"

    def delete(self, document_id: str) -> None:
        """Remove from all three stores. Index entries go first so a failure never leaves searchable orphans."""
        with self.db.session() as s:
            doc = s.get(Document, document_id)
            if doc is None:
                raise NotFound("Document not found")
            path = doc.storage_path
        self.store.delete_document(document_id)
        self.bm25.remove_document(document_id)
        with self.db.session() as s:
            doc = s.get(Document, document_id)
            if doc:
                s.delete(doc)
        if path:
            Path(path).unlink(missing_ok=True)

    def rebuild_bm25(self) -> int:
        """Rebuild the keyword index from PostgreSQL (called at startup)."""
        self.bm25.clear()
        with self.db.session() as s:
            rows = s.execute(
                select(DocumentChunk, Document.filename)
                .join(Document, Document.id == DocumentChunk.document_id)
                .where(Document.ingestion_status == "indexed")
            ).all()
            records = [to_record(c, name) for c, name in rows]
        self.bm25.add(records)
        return len(records)

    def sync_bm25_if_stale(self, min_interval_s: float = 2.0) -> bool:
        """Resync the in-memory BM25 index when PostgreSQL changed under it.

        Chunks written by another process (the CLI seeder, a second API worker)
        never reach this process's index directly; a cheap count comparison, at
        most once every ``min_interval_s``, detects that and triggers a rebuild.
        """
        now = time.monotonic()
        if now - self._last_sync < min_interval_s:
            return False
        self._last_sync = now
        with self.db.session() as s:
            expected = s.scalar(
                select(func.count(DocumentChunk.id))
                .join(Document, Document.id == DocumentChunk.document_id)
                .where(Document.ingestion_status == "indexed")
            ) or 0
        if expected != len(self.bm25):
            self.rebuild_bm25()
            return True
        return False

    def rebuild_vectors(self, batch_size: int = 64) -> int:
        """Re-embed every indexed chunk into the vector store.

        Used when Qdrant runs embedded in memory (free hosting without a vector DB):
        PostgreSQL holds the chunk text, so vectors are derived state, like BM25.
        """
        with self.db.session() as s:
            rows = s.execute(
                select(DocumentChunk, Document.filename)
                .join(Document, Document.id == DocumentChunk.document_id)
                .where(Document.ingestion_status == "indexed")
                .order_by(DocumentChunk.document_id, DocumentChunk.chunk_index)
            ).all()
            records = [to_record(c, name) for c, name in rows]
        for i in range(0, len(records), batch_size):
            batch = records[i : i + batch_size]
            self.store.upsert(batch, self.embedder.embed_documents([r.content for r in batch]))
        return len(records)

    def recover_interrupted(self) -> list[str]:
        """Documents left 'processing'/'pending' by a crash are re-queued."""
        with self.db.session() as s:
            docs = s.scalars(select(Document).where(Document.ingestion_status.in_(("pending", "processing")))).all()
            return [d.id for d in docs]
