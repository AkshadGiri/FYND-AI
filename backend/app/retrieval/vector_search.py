"""Semantic retrieval: embed the query, cosine-search Qdrant."""

from __future__ import annotations

from app.retrieval.embeddings import Embedder
from app.retrieval.types import ScoredChunk
from app.vectorstore.qdrant_client import QdrantVectorStore


class VectorSearcher:
    def __init__(self, embedder: Embedder, store: QdrantVectorStore) -> None:
        self.embedder = embedder
        self.store = store

    def embed(self, query: str) -> list[float]:
        return self.embedder.embed_query(query)

    def search_vector(self, vector: list[float], top_k: int, document_ids: list[str] | None = None,
                      owner_id: str | None = None) -> list[ScoredChunk]:
        return self.store.search(vector, top_k, document_ids, owner_id)

    def search(self, query: str, top_k: int, document_ids: list[str] | None = None,
               owner_id: str | None = None) -> list[ScoredChunk]:
        return self.search_vector(self.embed(query), top_k, document_ids, owner_id)
