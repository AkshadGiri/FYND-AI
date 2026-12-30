import type {
  ChatFinal, ConversationOut, DocumentDetail, DocumentOut, EvaluationRun, EvaluationRunDetail,
  Mode, Page, RetrievalTrace, Stats, Citation, AuthConfig, AuthResult, User, AdminUser, AdminStats, UploadLimits,
} from "@/types/api";

const BASE = ((import.meta.env.VITE_API_URL as string | undefined) ?? "").replace(/\/$/, "");
const TOKEN_KEY = "fynd_token";

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};
/** Fired when the server rejects our token (expired, revoked, account disabled). */
export const SESSION_EXPIRED = "fynd:session-expired";

function authHeaders(): Record<string, string> {
  const t = tokenStore.get();
  return t ? { Authorization: `Bearer ${t}` } : {};
}

/** `sent` is the token the rejected request used: a late 401 for a replaced token must not end the new session. */
function onUnauthorized(path: string, sent: string | null) {
  if (!path.startsWith("/api/auth/login") && !path.startsWith("/api/auth/signup") && sent && tokenStore.get() === sent) {
    tokenStore.clear();
    window.dispatchEvent(new Event(SESSION_EXPIRED));
  }
}

export class ApiError extends Error {
  constructor(message: string, public status: number, public details?: unknown) { super(message); }
}

/** The API's error format is {error: {message, details}}; anything else (a proxy's HTML page, say) falls back to the status text. */
function toError(status: number, statusText: string, body: string) {
  let msg = statusText, details;
  try { const b = JSON.parse(body); msg = b.error?.message ?? msg; details = b.error?.details; } catch { /* non-JSON */ }
  return new ApiError(msg || `Request failed (${status})`, status, details);
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const sent = tokenStore.get();
  const res = await fetch(BASE + path, { ...init, headers: { "Content-Type": "application/json", ...authHeaders(), ...init?.headers } });
  if (res.status === 401) onUnauthorized(path, sent);
  if (!res.ok) throw toError(res.status, res.statusText, await res.text());
  return res.status === 204 ? (undefined as T) : res.json();
}

/** XMLHttpRequest, because fetch can't report how much of a file has been sent. */
function uploadFile(file: File, onProgress?: (fraction: number) => void) {
  const path = "/api/documents/upload", sent = tokenStore.get();
  return new Promise<{ document: DocumentOut }>((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", BASE + path);
    for (const [k, v] of Object.entries(authHeaders())) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    x.onload = () => {
      if (x.status === 401) onUnauthorized(path, sent);
      if (x.status >= 200 && x.status < 300) resolve(JSON.parse(x.responseText)); else reject(toError(x.status, x.statusText, x.responseText));
    };
    x.onerror = () => reject(new ApiError("The connection failed. Check your network and try again.", 0));
    const fd = new FormData();
    fd.append("file", file);
    x.send(fd);
  });
}

const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });

export const api = {
  authConfig: () => req<AuthConfig>("/api/auth/config"),
  login: (email: string, password: string) => req<AuthResult>("/api/auth/login", post({ email, password })),
  signup: (email: string, password: string, name?: string) => req<AuthResult>("/api/auth/signup", post({ email, password, name })),
  me: (signal?: AbortSignal) => req<User>("/api/auth/me", { signal }),
  changePassword: (current_password: string, new_password: string) => req<AuthResult>("/api/auth/password", post({ current_password, new_password })),
  logoutAll: () => req<void>("/api/auth/logout-all", { method: "POST" }),
  adminUsers: (q = "", limit = 100) => req<Page<AdminUser>>(`/api/admin/users?limit=${limit}&q=${encodeURIComponent(q)}`),
  adminUser: (id: string) => req<AdminUser>(`/api/admin/users/${id}`),
  adminUpdateUser: (id: string, patch: { is_active?: boolean; role?: string }) =>
    req<User>(`/api/admin/users/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  adminStats: () => req<AdminStats>("/api/admin/stats"),
  userDocuments: (userId: string, limit = 200) => req<Page<DocumentOut>>(`/api/documents?limit=${limit}&owner_id=${userId}`),
  userHistory: (userId: string, limit = 100) => req<Page<ConversationOut>>(`/api/chat/history?limit=${limit}&user_id=${userId}`),
  stats: () => req<Stats>("/api/stats"),
  ready: () => req<{ status: string; checks: Record<string, unknown> }>("/api/health/ready"),
  documents: (limit = 100) => req<Page<DocumentOut>>(`/api/documents?limit=${limit}`),
  limits: () => req<UploadLimits>("/api/documents/limits"),
  document: (id: string) => req<DocumentDetail>(`/api/documents/${id}`),
  upload: uploadFile,
  deleteDocument: (id: string) => req<void>(`/api/documents/${id}`, { method: "DELETE" }),
  reindex: (id: string) => req<DocumentOut>(`/api/documents/${id}/reindex`, { method: "POST" }),
  inspect: (query: string, mode: Mode, extra: Record<string, unknown> = {}) =>
    req<RetrievalTrace>("/api/retrieval/inspect", { method: "POST", body: JSON.stringify({ query, mode, ...extra }) }),
  /** Titles only, newest first. */
  history: (offset = 0, limit = 30) => req<Page<ConversationOut>>(`/api/chat/history?limit=${limit}&offset=${offset}&include_messages=false`),
  conversation: (id: string) => req<Page<ConversationOut>>(`/api/chat/history?conversation_id=${encodeURIComponent(id)}`),
  renameConversation: (id: string, title: string) => req<ConversationOut>(`/api/chat/conversations/${id}`, { method: "PATCH", body: JSON.stringify({ title }) }),
  deleteConversation: (id: string) => req<void>(`/api/chat/conversations/${id}`, { method: "DELETE" }),
  runs: (limit = 30) => req<Page<EvaluationRun>>(`/api/evaluation/runs?limit=${limit}`),
  run: (id: string) => req<EvaluationRunDetail>(`/api/evaluation/runs/${id}`),
  startRun: (body: Record<string, unknown>) => req<EvaluationRun>("/api/evaluation/run", { method: "POST", body: JSON.stringify(body) }),
  /** Exports need the bearer token, so fetch the file and hand the browser a blob link. */
  exportRun: async (id: string, format: "csv" | "json") => {
    const res = await fetch(`${BASE}/api/evaluation/runs/${id}/export?format=${format}`, { headers: authHeaders() });
    if (!res.ok) throw new ApiError(res.statusText, res.status);
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement("a"), { href: url, download: `evaluation-${id}.${format}` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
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
  const sent = tokenStore.get();
  const res = await fetch(BASE + "/api/chat/stream", { method: "POST", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify(body), signal });
  if (res.status === 401) onUnauthorized("/api/chat/stream", sent);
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
