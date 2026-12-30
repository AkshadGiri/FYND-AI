export type Mode = "vector" | "bm25" | "hybrid" | "hybrid_rerank";

export interface Page<T> { items: T[]; total: number; limit: number; offset: number }

export interface DocumentOut {
  id: string; filename: string; file_type: string; file_hash: string; file_size: number;
  ingestion_status: "pending" | "processing" | "indexed" | "failed"; ingestion_error: string | null;
  total_chunks: number; total_pages: number | null; metadata: Record<string, unknown>;
  created_at: string; updated_at: string;
}
export interface UploadLimits {
  max_upload_mb: number; allowed_types: string[]; documents_used: number; max_documents: number | null; bytes_used: number; max_bytes: number | null;
}
export interface ChunkOut { id: string; chunk_index: number; content: string; page_number: number | null; token_count: number; metadata: Record<string, unknown> }
export interface DocumentDetail extends DocumentOut { chunks: ChunkOut[] }

export interface ChunkBase {
  chunk_id: string; document_id: string; document_name: string; content: string;
  chunk_index: number; page_number: number | null; metadata: Record<string, unknown>;
}
export interface ScoredChunk extends ChunkBase { rank: number; score: number; method: string }
export interface FusedChunk extends ChunkBase {
  rank: number; rrf_score: number; vector_rank: number | null; vector_score: number | null;
  bm25_rank: number | null; bm25_score: number | null; rerank_score: number | null; rerank_rank: number | null;
  sources: string[];
}
export interface RetrievalTrace {
  /** What was searched for; `original_query` is what the user typed when a follow-up was rewritten. */
  query: string; original_query?: string | null; rewrite?: "llm" | "key_terms" | null; mode: Mode; config: Record<string, unknown>;
  vector_results: ScoredChunk[]; bm25_results: ScoredChunk[]; fused_results: FusedChunk[];
  reranked_results: FusedChunk[]; final_context: FusedChunk[]; timings_ms: Record<string, number>;
}

export interface Citation {
  id: number; chunk_id: string; document_id: string; document_name: string; page_number: number | null;
  chunk_index: number; content: string; rerank_score: number | null; cited?: boolean;
}
export interface ParagraphValidation {
  index: number; text: string; status: string; cited_ids: number[]; invalid_ids: number[];
  support_score: number | null; issues: string[]; entailment: string | null;
}
export interface Validation {
  status: string; paragraphs: ParagraphValidation[]; citation_coverage: number; supported_ratio: number;
  invalid_citations: number[]; cited_sources: number[]; feedback: string[]; gate_reason?: string;
  warning?: string | null; generation_mode?: string;
}
export interface ChatFinal {
  conversation_id: string; message_id: string; answer: string; status: string; generation_mode: string;
  warning: string | null; citations: Citation[]; validation: Validation | null; attempts: number;
  usage: Record<string, number>; timings_ms: Record<string, number>;
}
export interface MessageOut {
  id: string; role: "user" | "assistant"; content: string; citations: Citation[]; validation_status: string | null;
  validation: Validation | null; trace: RetrievalTrace | null; retrieval_latency_ms: number | null;
  generation_latency_ms: number | null; created_at: string;
}
export interface ConversationOut { id: string; title: string | null; created_at: string; messages: MessageOut[] }

export type MetricAgg = Record<string, number | null | string | Record<string, unknown>>;
export interface RunMetrics {
  k: number;
  retrieval: Record<string, MetricAgg>;
  generation: Record<string, unknown>;
  ragas: { status: string; reason?: string | null } & Record<string, unknown>;
  corpus: { documents: number; chunks: number };
  questions: number;
  follow_ups?: { status: string; reason?: string; method?: string; cases?: number; without_context?: MetricAgg; with_context?: MetricAgg };
  dataset_warnings: Record<string, string[]>;
}
export interface EvaluationRun {
  id: string; dataset_version: string; configuration: Record<string, unknown>; metrics: RunMetrics;
  status: string; error: string | null; created_at: string; completed_at: string | null;
}
export interface EvaluationResult {
  id: string; question_id: string; strategy: string; question: string;
  retrieval_metrics: Record<string, unknown>; ragas_metrics: Record<string, unknown>;
  retrieved_chunks: { chunk_id: string; document_name: string; relevant: boolean; content: string; chunk_index: number }[];
  generated_answer: string | null;
}
export interface EvaluationRunDetail extends EvaluationRun { results: EvaluationResult[] }

export interface Stats {
  documents: number; chunks: number; questions: number; conversations: number;
  avg_retrieval_latency_ms: number | null; avg_generation_latency_ms: number | null;
  validation_statuses: Record<string, number>; stage_latency_ms: Record<string, number>;
  latest_evaluation: { id: string; created_at: string; metrics: RunMetrics; configuration: Record<string, unknown> } | null;
  config: Record<string, unknown>; llm_configured: boolean; is_admin: boolean;
}

export interface User {
  id: string; email: string; name: string | null; role: "user" | "admin"; is_active: boolean;
  created_at: string; last_login_at: string | null;
}
export interface AuthConfig { allow_signup: boolean; password_min_length?: number }
export interface AuthResult { token: string; user: User }
export interface AdminUser extends User { documents: number; conversations: number; questions: number; last_activity_at: string | null }
export interface AdminStats {
  users: number; active_users: number; documents: number; chunks: number; conversations: number; questions: number;
  avg_retrieval_latency_ms: number | null; avg_generation_latency_ms: number | null;
  validation_statuses: Record<string, number>; stage_latency_ms: Record<string, number>;
  latest_evaluation: Stats["latest_evaluation"]; llm_configured: boolean;
}
