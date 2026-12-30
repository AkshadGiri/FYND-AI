# Development

[← Back to the README](../README.md)

## Local development

```bash
# backend (Python 3.12+)
cd backend
python -m venv .venv && .venv/bin/pip install torch --index-url https://download.pytorch.org/whl/cpu
.venv/bin/pip install -r requirements-dev.txt
docker compose up -d postgres qdrant        # from repo root
DATABASE_URL=postgresql+psycopg://fynd:fynd@localhost:5433/fynd alembic upgrade head
DATABASE_URL=postgresql+psycopg://fynd:fynd@localhost:5433/fynd uvicorn app.main:app --reload

# frontend
cd frontend && npm install && npm run dev   # http://localhost:5173, proxies /api to :8000
```

## Tests

```bash
cd backend && pytest        # 135 tests: ingestion, retrieval, RRF, reranking, citations, follow-ups, metrics, API, auth, isolation, limits
cd frontend && npm test     # 59 tests: chat streaming and URLs, history, uploads, overview, inspector, Markdown and citations, sessions, labels, crash screen, CSP

# Browser tests (Chrome and Firefox, 1366 and 390 px). They need the backend requirements and a build
cd frontend && npx playwright install chromium firefox
npm run build && npm run test:e2e
```

The backend tests replace external dependencies with deterministic stand-ins: SQLite for PostgreSQL, embedded in-memory Qdrant (the real Qdrant query engine), a hashing embedder, a lexical reranker, a scripted LLM, and an `httpx.MockTransport` for the OpenAI-compatible client. Integration tests drive the full HTTP flow: upload → background ingestion → inspect → chat (blocking and SSE) → history → evaluation run → export → delete.

The browser tests run the built site, with its production Content-Security-Policy, against the real API with stand-in models. They cover sign-in, upload, ask, stop, starting a new conversation mid-reply, refresh, document selection, the inspector, the overview and accessibility. Any console error fails the test. The [GitHub Actions workflow](../.github/workflows/ci.yml) is set up to run all of them, plus the type check and the build, on every pull request and every push to `main`.

## Configuration

Every setting is an environment variable; see [.env.example](../.env.example). The most important ones:

| Variable | Default | Purpose |
|---|---|---|
| `LLM_API_BASE` / `LLM_API_KEY` / `LLM_MODEL` | OpenAI / empty / `gpt-4o-mini` | Any OpenAI-compatible endpoint (OpenAI, OpenRouter, Groq, vLLM, Ollama…). Empty key → extractive mode. |
| `EVALUATOR_API_KEY` / `EVALUATOR_MODEL` | falls back to `LLM_*` | RAGAS judge, kept separate from the generator. |
| `EMBEDDING_PROVIDER` / `EMBEDDING_MODEL` | `sentence-transformers` / `all-MiniLM-L6-v2` | `openai` uses any `/v1/embeddings` endpoint. |
| `CHUNK_SIZE` / `CHUNK_OVERLAP` | 800 / 120 | Live-index chunking (tokens). |
| `VECTOR_TOP_K` / `BM25_TOP_K` / `RRF_K` / `RERANK_CANDIDATES` / `FINAL_TOP_K` | 10 / 10 / 60 / 20 / 5 | Retrieval parameters (also overridable per request). |
| `RERANKER_MODEL` / `MIN_RERANK_SCORE` | ms-marco-MiniLM-L-6-v2 / −6.0 | Reranker and the insufficient-evidence threshold. |
| `CITATION_SUPPORT_THRESHOLD` / `CITATION_WEAK_THRESHOLD` | 0.35 / 0.20 | Support-score cut-offs. |
| `MAX_UPLOAD_MB` / `RATE_LIMIT_PER_MINUTE` | 25 / 120 | Upload size and per-client rate limits. |
| `AUTH_RATE_LIMIT_PER_MINUTE` | 10 | Sign-in and sign-up attempts per client. |
| `LOGIN_MAX_FAILURES` / `LOGIN_FAILURE_WINDOW_MINUTES` | 10 / 15 | Failed sign-ins allowed per email address, from any number of clients. |
| `CLIENT_IP_HEADER` | empty | Header that holds the client address behind a proxy. Empty uses the socket address. Only name a header your proxy sets itself. |
| `MAX_DOCUMENTS_PER_USER` / `MAX_STORAGE_MB_PER_USER` / `MAX_QUESTIONS_PER_DAY` | 100 / 100 / 200 | Per-user limits. `0` means unlimited, and admins are exempt. `Dockerfile.render` lowers them to 25 / 20 / 100. |

API credentials are only ever read on the server; the frontend never sees them.
