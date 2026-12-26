"""Qdrant vector store wrapper (cosine similarity, payload filtering, persistence)."""

from __future__ import annotations

import threading
import uuid
import warnings
from contextlib import nullcontext

from qdrant_client import QdrantClient, models

from app.retrieval.types import ChunkRecord, ScoredChunk


def point_id(chunk_id: str) -> str:
    # Qdrant ids must be UUIDs or ints; chunk ids are already UUID strings,
    # but normalise anything else deterministically.
    try:
        return str(uuid.UUID(chunk_id))
    except ValueError:
        return str(uuid.uuid5(uuid.NAMESPACE_URL, chunk_id))


def _is_embedded(client: QdrantClient) -> bool:
    try:
        from qdrant_client.local.qdrant_local import QdrantLocal
    except ImportError:  # pragma: no cover
        return False
    return isinstance(getattr(client, "_client", None), QdrantLocal)


class QdrantVectorStore:
    def __init__(self, client: QdrantClient, collection: str, dimension: int) -> None:
        self.client = client
        # Embedded (in-memory / on-disk) Qdrant is plain Python with no locking: concurrent ingestion
        # threads corrupt its point masks. Serialise every call there; a Qdrant server handles its own concurrency.
        self._lock = threading.RLock() if _is_embedded(client) else nullcontext()
        self.collection = collection
        self.dimension = dimension
        self.ensure_collection()

    @classmethod
    def from_settings(cls, settings, dimension: int, collection: str | None = None) -> "QdrantVectorStore":
        if settings.qdrant_location:
            client = QdrantClient(location=settings.qdrant_location) if settings.qdrant_location == ":memory:" else QdrantClient(path=settings.qdrant_location)
        else:
            api_key = settings.qdrant_api_key.get_secret_value() if settings.qdrant_api_key else None
            client = QdrantClient(url=settings.qdrant_url, api_key=api_key, timeout=30)
        return cls(client, collection or settings.qdrant_collection, dimension)

    def ensure_collection(self) -> None:
        if not self.client.collection_exists(self.collection):
            self.client.create_collection(
                self.collection,
                vectors_config=models.VectorParams(size=self.dimension, distance=models.Distance.COSINE),
            )
            with warnings.catch_warnings():  # embedded mode ignores payload indexes; server mode uses it
                warnings.simplefilter("ignore", UserWarning)
                self.client.create_payload_index(self.collection, "document_id", models.PayloadSchemaType.KEYWORD)
                self.client.create_payload_index(self.collection, "metadata.owner_id", models.PayloadSchemaType.KEYWORD)

    def upsert(self, chunks: list[ChunkRecord], vectors: list[list[float]]) -> None:
        if not chunks:
            return
        points = [
            models.PointStruct(
                id=point_id(c.chunk_id),
                vector=v,
                payload={
                    "chunk_id": c.chunk_id,
                    "document_id": c.document_id,
                    "document_name": c.document_name,
                    "content": c.content,
                    "chunk_index": c.chunk_index,
                    "page_number": c.page_number,
                    "metadata": c.metadata,
                },
            )
            for c, v in zip(chunks, vectors, strict=True)
        ]
        with self._lock:
            for i in range(0, len(points), 256):
                self.client.upsert(self.collection, points=points[i : i + 256], wait=True)

    def delete_document(self, document_id: str) -> None:
        with self._lock:
            self.client.delete(
                self.collection,
                points_selector=models.FilterSelector(
                    filter=models.Filter(must=[models.FieldCondition(key="document_id", match=models.MatchValue(value=document_id))])
                ),
                wait=True,
            )

    def count(self, document_id: str | None = None) -> int:
        flt = None
        if document_id:
            flt = models.Filter(must=[models.FieldCondition(key="document_id", match=models.MatchValue(value=document_id))])
        with self._lock:
            return self.client.count(self.collection, count_filter=flt, exact=True).count

    def search(self, vector: list[float], top_k: int, document_ids: list[str] | None = None,
               owner_id: str | None = None) -> list[ScoredChunk]:
        must = []
        if document_ids:
            must.append(models.FieldCondition(key="document_id", match=models.MatchAny(any=document_ids)))
        if owner_id:
            must.append(models.FieldCondition(key="metadata.owner_id", match=models.MatchValue(value=owner_id)))
        flt = models.Filter(must=must) if must else None
        with self._lock:
            res = self.client.query_points(self.collection, query=vector, limit=top_k, query_filter=flt, with_payload=True)
        out = []
        for rank, p in enumerate(res.points, start=1):
            pl = p.payload or {}
            out.append(
                ScoredChunk(
                    chunk=ChunkRecord(
                        chunk_id=pl["chunk_id"],
                        document_id=pl["document_id"],
                        document_name=pl.get("document_name", ""),
                        content=pl.get("content", ""),
                        chunk_index=pl.get("chunk_index", 0),
                        page_number=pl.get("page_number"),
                        metadata=pl.get("metadata") or {},
                    ),
                    score=round(float(p.score), 6),
                    rank=rank,
                    method="vector",
                )
            )
        return out

    def ping(self) -> bool:
        with self._lock:
            self.client.get_collections()
        return True
