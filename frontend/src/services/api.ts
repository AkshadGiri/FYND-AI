import type {
  ChatFinal, ConversationOut, DocumentDetail, DocumentOut, EvaluationRun, EvaluationRunDetail,
  Mode, Page, RetrievalTrace, Stats, Citation,
} from "@/types/api";

const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? "";

export class ApiError extends Error {
  constructor(message: string, public status: number, public details?: unknown) { super(message); }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(BASE + path, { ...init, headers: { ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }), ...init?.headers } });
  if (!res.ok) {
    let msg = res.statusText, details;
    try { const b = await res.json(); msg = b.error?.message ?? msg; details = b.error?.details; } catch { /* non-JSON */ }
    throw new ApiError(msg, res.status, details);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export const api = {
  stats: () => req<Stats>("/api/stats"),
  ready: () => req<{ status: string; checks: Record<string, unknown> }>("/api/health/ready"),
  documents: (limit = 100) => req<Page<DocumentOut>>(`/api/documents?limit=${limit}`),
  document: (id: string) => req<DocumentDetail>(`/api/documents/${id}`),
  upload: (file: File) => { const fd = new FormData(); fd.append("file", file); return req<{ document: DocumentOut }>("/api/documents/upload", { method: "POST", body: fd }); },
  deleteDocument: (id: string) => req<void>(`/api/documents/${id}`, { method: "DELETE" }),
  reindex: (id: string) => req<DocumentOut>(`/api/documents/${id}/reindex`, { method: "POST" }),
  inspect: (query: string, mode: Mode, extra: Record<string, unknown> = {}) =>
    req<RetrievalTrace>("/api/retrieval/inspect", { method: "POST", body: JSON.stringify({ query, mode, ...extra }) }),
  history: (limit = 30) => req<Page<ConversationOut>>(`/api/chat/history?limit=${limit}`),
  conversation: (id: string) => req<Page<ConversationOut>>(`/api/chat/history?conversation_id=${id}`),
  runs: (limit = 30) => req<Page<EvaluationRun>>(`/api/evaluation/runs?limit=${limit}`),
  run: (id: string) => req<EvaluationRunDetail>(`/api/evaluation/runs/${id}`),
  startRun: (body: Record<string, unknown>) => req<EvaluationRun>("/api/evaluation/run", { method: "POST", body: JSON.stringify(body) }),
  exportUrl: (id: string, format: "csv" | "json") => `${BASE}/api/evaluation/runs/${id}/export?format=${format}`,
};

export interface StreamHandlers {
  onMeta?: (d: { conversation_id: string }) => void;
  onRetrieval?: (t: RetrievalTrace) => void;
  onSources?: (c: Citation[]) => void;
  onToken?: (delta: string) => void;
  onValidating?: () => void;
  onFinal?: (f: ChatFinal) => void;
  onError?: (msg: string) => void;
}

/** POST + Server-Sent Events reader (EventSource cannot POST). */
export async function streamChat(body: Record<string, unknown>, h: StreamHandlers, signal?: AbortSignal) {
  const res = await fetch(BASE + "/api/chat/stream", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  if (!res.ok || !res.body) {
    let msg = res.statusText;
    try { msg = (await res.json()).error?.message ?? msg; } catch { /* ignore */ }
    h.onError?.(msg);
    return;
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const ev = /^event: (.*)$/m.exec(block)?.[1];
      const raw = /^data: (.*)$/m.exec(block)?.[1];
      const data = raw ? JSON.parse(raw) : null;
      switch (ev) {
        case "meta": h.onMeta?.(data); break;
        case "retrieval": h.onRetrieval?.(data); break;
        case "sources": h.onSources?.(data); break;
        case "token": h.onToken?.(data.delta); break;
        case "validating": h.onValidating?.(); break;
        case "final": h.onFinal?.(data); break;
        case "error": h.onError?.(data.message); break;
      }
    }
  }
}
