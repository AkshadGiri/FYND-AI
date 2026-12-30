"""Pydantic request/response schemas for the REST API."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Generic, Literal, TypeVar

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

T = TypeVar("T")
Mode = Literal["vector", "bm25", "hybrid", "hybrid_rerank"]


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    limit: int
    offset: int


class DocumentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    filename: str
    file_type: str
    file_hash: str
    file_size: int
    ingestion_status: str
    ingestion_error: str | None
    total_chunks: int
    total_pages: int | None
    metadata: dict = Field(default_factory=dict, validation_alias="doc_metadata")
    created_at: datetime
    updated_at: datetime


class ChunkOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    chunk_index: int
    content: str
    page_number: int | None
    token_count: int
    metadata: dict = Field(default_factory=dict, validation_alias="chunk_metadata")


class DocumentDetail(DocumentOut):
    chunks: list[ChunkOut]


class UploadResponse(BaseModel):
    document: DocumentOut
    message: str


class UploadLimits(BaseModel):
    max_upload_mb: int
    allowed_types: list[str]
    documents_used: int
    max_documents: int | None  # None = unlimited
    bytes_used: int
    max_bytes: int | None


class RetrievalRequest(BaseModel):
    query: str = Field(min_length=1, max_length=2000)
    mode: Mode | None = None
    document_ids: list[str] | None = None
    vector_top_k: int | None = Field(None, ge=1, le=100)
    bm25_top_k: int | None = Field(None, ge=1, le=100)
    rrf_k: int | None = Field(None, ge=0, le=1000)
    rerank_candidates: int | None = Field(None, ge=1, le=100)
    final_top_k: int | None = Field(None, ge=1, le=20)


class ChatRequest(RetrievalRequest):
    conversation_id: str | None = None


class MessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    role: str
    content: str
    citations: list = Field(default_factory=list)
    validation_status: str | None
    validation: dict | None
    trace: dict | None
    retrieval_latency_ms: float | None
    generation_latency_ms: float | None
    created_at: datetime


class ConversationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    title: str | None
    created_at: datetime
    messages: list[MessageOut] = Field(default_factory=list)


class ConversationPatch(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class ChatResponse(BaseModel):
    conversation_id: str
    message_id: str
    answer: str
    status: str
    generation_mode: str
    warning: str | None
    citations: list[dict]
    validation: dict | None
    attempts: int
    usage: dict
    timings_ms: dict[str, float]
    retrieval: dict


class EvaluationRequest(BaseModel):
    strategies: list[Mode] = Field(default_factory=lambda: ["vector", "bm25", "hybrid", "hybrid_rerank"], min_length=1)
    top_k: int = Field(5, ge=1, le=20)
    include_generation: bool = True
    generation_strategy: Mode = "hybrid_rerank"
    chunk_size: int | None = Field(None, ge=50, le=4000)
    chunk_overlap: int | None = Field(None, ge=0, le=1000)


class EvaluationRunOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    dataset_version: str
    configuration: dict
    metrics: dict
    status: str
    error: str | None
    created_at: datetime
    completed_at: datetime | None


class EvaluationResultOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    question_id: str
    strategy: str
    question: str
    retrieval_metrics: dict
    ragas_metrics: dict
    retrieved_chunks: list
    generated_answer: str | None


class EvaluationRunDetail(EvaluationRunOut):
    results: list[EvaluationResultOut]


class HealthOut(BaseModel):
    status: str
    checks: dict[str, Any] = Field(default_factory=dict)
