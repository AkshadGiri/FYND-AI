# API

[← Back to the README](../README.md)

| Method | Path | Description |
|---|---|---|
| POST | `/api/documents/upload` | Multipart upload → 202, ingestion runs in the background (409 on duplicate) |
| GET | `/api/documents` | Paginated list (`limit`, `offset`, `status`) |
| GET | `/api/documents/{id}` | Metadata and all chunks |
| GET | `/api/documents/limits` | Allowed types, maximum file size and the caller's remaining quota |
| DELETE | `/api/documents/{id}` | Removes the document from PostgreSQL, Qdrant, BM25 and disk |
| POST | `/api/documents/{id}/reindex` | Re-parse and re-index (idempotent) |
| POST | `/api/chat/query` | Answer + citations + validation + timings + full retrieval trace |
| POST | `/api/chat/stream` | SSE: `meta`, `retrieval`, `sources`, `token`*, `validating`, `final` \| `error` |
| GET | `/api/chat/history` | Paginated conversations (`conversation_id` for one, `include_messages=false` for titles only) |
| PATCH/DELETE | `/api/chat/conversations/{id}` | Rename or delete a conversation (owner only) |
| POST | `/api/retrieval/search` | Final ranked chunks for a mode |
| POST | `/api/retrieval/inspect` | Every pipeline stage |
| POST | `/api/evaluation/run` | Start a benchmark (strategies, K, generation on/off, chunking) |
| GET | `/api/evaluation/runs` · `/runs/{id}` · `/runs/{id}/export?format=csv\|json` | History, details, export |
| GET | `/api/evaluation/compare?run_ids=a,b` | Metric deltas between runs |
| GET | `/api/evaluation/dataset` | The evaluation dataset |
| GET | `/api/health` · `/api/health/ready` · `/api/metrics` · `/api/stats` | Liveness, readiness, Prometheus (admin), dashboard summary |
| POST | `/api/auth/signup` · `/api/auth/login` | Create an account / sign in → `{token, user}` |
| GET/POST | `/api/auth/me` · `/api/auth/password` · `/api/auth/logout-all` | Current user, change password, revoke all sessions |
| GET/PATCH | `/api/admin/users` · `/api/admin/users/{id}` | Admin: users with activity; enable/disable, change role |
| GET | `/api/admin/stats` | Admin: system-wide usage, latency and validation stats |

Every endpoint except health, readiness and `/api/auth/{signup,login,config}` requires a bearer token. Evaluation and admin routes also require the admin role. Admins can pass `owner_id` to `/api/documents` and `user_id` to `/api/chat/history` to view another user's data.

Errors share one shape, `{"error": {"code", "message", "details?"}, "request_id"}`, and every response carries an `X-Request-ID` header.
