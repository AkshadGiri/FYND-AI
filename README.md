# FYND RAG

**Find the Evidence. Trust the Answer.**

[![CI](https://github.com/AkshadGiri/FYND-AI/actions/workflows/ci.yml/badge.svg)](https://github.com/AkshadGiri/FYND-AI/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-7c5cff.svg)](LICENSE)
[![Live demo](https://img.shields.io/badge/demo-fynd--rag.vercel.app-7c5cff.svg)](https://fynd-rag.vercel.app)

[Live demo](https://fynd-rag.vercel.app) · [Screenshots](#screenshots) · [Evidence](#evidence) · [Quick start](#quick-start-docker) · [References](#references)

FYND RAG is a document research assistant. You upload documents and ask questions. It retrieves passages with four interchangeable strategies (dense vector search, BM25, Reciprocal Rank Fusion and cross-encoder reranking). It then generates an answer in which every factual paragraph carries an inline citation, and checks each citation separately: is it real, and does the cited passage actually support the claim? Retrieval quality is measured against a fixed evaluation dataset. RAGAS also runs when an evaluator LLM is configured.

![Research chat: a question about an error code, answered with a citation, and a follow-up question](docs/images/chat.png)

*"Is it retryable?" is understood as a question about PAY-4012. Each answer is quoted from a source, and its citation is checked against that source.*

---

## The problem it solves

A basic "chat with your PDF" app has three failure modes:

1. **Wrong passages.** Dense embeddings miss exact identifiers such as error codes, flags and SKUs. Keyword search misses paraphrases.
2. **Hallucinated or decorative citations.** The model cites `[2]`, but passage 2 never says that.
3. **No measurement.** There is no evidence that one retrieval setup is better than another.

FYND RAG handles each one: hybrid retrieval plus reranking for (1), an independent citation validator with controlled regeneration for (2), and a reproducible benchmark with persisted history for (3).

## Features

- **Research overview:** documents, questions and average times, activity per day, how many answers had verified citations, and your latest documents. Every number comes from your own data; a new account sees the steps to get started instead.
- **Ingestion:** PDF, DOCX, TXT and Markdown. Uploads are validated by extension, MIME type and content sniffing, and checked for duplicates by SHA-256. Text is cleaned and split into sentence-aware chunks (800 tokens, 120 overlap by default) that never cross a page boundary, so each citation resolves to exactly one page. Processing runs in the background, and an interrupted ingestion is picked up again after a restart.
- **Four retrieval modes:** `vector`, `bm25`, `hybrid` (RRF) and `hybrid_rerank` (RRF + cross-encoder). All parameters come from environment variables or per-request overrides.
- **Follow-up questions:** "Is it retryable?" is resolved against the conversation before retrieval. With an LLM the question is rewritten to stand alone; without one, the key terms of the previous question are added. Earlier answers are never used as evidence, and the inspector shows the rewritten query.
- **Conversations:** every conversation has its own URL that survives a refresh and the Back button. Conversations can be renamed and deleted.
- **Evidence beside the answer:** clicking a citation opens the exact passage with its surrounding text next to the answer (in a drawer on smaller screens). An answer can be copied together with its sources.
- **Document library:** drag and drop, upload progress for each file, search by name, filters by status and type, and a preview of each document's passages.
- **Search in chosen documents:** a question can be limited to one or more of your documents.
- **Phones and accessibility:** below 768 px the navigation and the chat history become drawers and the document table becomes cards; nothing is cut off at 360 px. The main pages pass axe's automated WCAG 2.2 A and AA rules at 1366 and 390 px.
- **Retrieval inspector:** one table compares the rank and score of every passage in vector search, BM25, RRF and the cross-encoder, and shows which passages reached the final context. Each stage can also be opened on its own, with the exact context sent to the LLM.
- **Strict inline citations:** the backend assigns citation numbers, and the LLM never invents source metadata. Answers render as Markdown with clickable citations; raw HTML is shown as text and remote images are not loaded.
- **Citation validation:** a deterministic check for missing or invalid IDs, a lexical + semantic support score for each sentence, and an optional LLM entailment veto. A failed answer gets one regeneration with feedback. If it fails again, only verified paragraphs are kept and a warning is shown.
- **Insufficient evidence:** if nothing is retrieved, or the top cross-encoder score is below a threshold, the LLM is not called at all.
- **Evaluation:** Precision@K, Recall@K, Hit Rate@K, MRR and NDCG@K are implemented from scratch for every strategy. RAGAS adds Context Precision, Context Recall, Faithfulness and Answer Relevancy. Generation is also scored on abstention accuracy and citation coverage. Every run is persisted, comparable, and exportable to CSV or JSON.
- **Observability:** structured JSON logs with request IDs, per-stage latency, Prometheus metrics at `/api/metrics`, and liveness and readiness probes.
- **Works without paid services:** local embeddings and reranker. Without an LLM key, the chat runs in a clearly labelled *extractive* mode that quotes the cited passages word for word.

## Screenshots

![Research overview: totals, activity per day, how the answers held up, and recent documents](docs/images/overview.png)

| | |
|---|---|
| ![Evidence panel](docs/images/citation.png) **Citations open their source.** Click a number to read the exact passage it refers to. | ![Retrieval inspector](docs/images/inspector.png) **Retrieval inspector.** The rank and score of each passage at every stage. |
| ![Evaluation page](docs/images/evaluation.png) **Evaluation.** All four strategies on the same dataset. Metrics that were not measured show "—". | ![Documents page](docs/images/documents.png) **Documents.** Upload, search, filter and open your files. |

![Four phone screens: overview, chat, retrieval inspector and documents](docs/images/mobile.png)

**On a phone (390 px).** Overview, chat, retrieval inspector and documents.

The screenshots show this repository's code running locally with the free-tier models (int8 ONNX) on [data/sample_documents](data/sample_documents), without an LLM key (extractive mode).

## Architecture

```
                ┌──────────────────────────── React + TS + Tailwind (nginx) ───────────────────────────┐
                │ Dashboard · Research Chat (SSE) · Retrieval Inspector · Documents · Evaluation        │
                └──────────────────────────────────────────┬───────────────────────────────────────────┘
                                                           │ /api
┌──────────────────────────────────────────── FastAPI ─────┴────────────────────────────────────────────┐
│  api/routes ──► services (chat_service, container wiring)                                              │
│                                                                                                        │
│  ingestion/            retrieval/                      generation/                 evaluation/          │
│  parser ─► chunker ─►  vector_search ─┐                prompt_templates            dataset (relevance)  │
│  pipeline (3 stores)   bm25_search ───┼─► fusion (RRF) llm_provider (OpenAI-compat) retrieval_metrics    │
│                        reranker ◄─────┘   │            answer_generator            ragas_evaluator      │
│                        hybrid_retriever ◄─┘            citation_validator          runner · comparison  │
└───────┬───────────────────────┬──────────────────────────────┬─────────────────────────────────────────┘
        │                       │                              │
   PostgreSQL               Qdrant                    In-memory BM25 index
 (documents, chunks,   (vectors + payload,         (derived; rebuilt from PostgreSQL
  conversations, eval)   cosine, doc filter)          chunks at startup)
```

PostgreSQL is the source of truth for chunk text. Qdrant holds the vectors. The BM25 index is derived state that is rebuilt at startup. Deletion removes index entries first and the database row second, so a failure can never leave chunks that are still searchable but unmanaged. A failed ingestion rolls back its partial index writes.

## How each retrieval component contributes

| Stage | What it does | Why it is there |
|---|---|---|
| **Vector search** | Embeds the query with `all-MiniLM-L6-v2` (384-d, normalised) and runs a cosine top-K search in Qdrant, with an optional `document_id` filter. | Finds paraphrases and synonyms ("lowering memory usage" ↔ "reducing RAM"). |
| **BM25** | Scores chunks with Okapi BM25 (k1=1.5, b=0.75) using Lucene's non-negative IDF `log(1 + (N−n+0.5)/(n+0.5))`. The tokenizer keeps identifiers such as `GW_FAILOVER_SECONDARY`, `PAY-4012`, `HTTP/2` and `v1.2.3` intact and also emits their parts. | Rare exact tokens get a very high IDF weight, which is where dense models are weakest. The stock rank-bm25 IDF goes *negative* for terms found in more than half of the chunks, which breaks small corpora; a unit test covers this. |
| **Reciprocal Rank Fusion** | `RRF(d) = Σᵢ 1 / (k + rankᵢ(d))` with k = 60. Deduplicates chunks and keeps each chunk's vector rank and score, BM25 rank and score, and which retriever(s) returned it. | Cosine and BM25 scores sit on incompatible scales, so adding them is meaningless. RRF combines ranks only. |
| **Cross-encoder rerank** | `cross-encoder/ms-marco-MiniLM-L-6-v2` scores each (query, passage) pair jointly over the top 20 fused candidates and keeps the top 5. | Much more precise than bi-encoders, but too slow for the whole corpus, so it runs on a small candidate set. Its score also drives the insufficient-evidence check. |

## Citation validation

For every paragraph (each list item counts as its own unit):

1. **Reference validity (deterministic).** Parses `[n]`, `[n, m]` and `[n][m]`. Any ID that is not one of the passages retrieved for this question → `invalid_citation`. A factual paragraph with no citation → `missing_citation`. Headings, list lead-ins ("Key points:") and explicit statements of a gap → `non_factual`.
2. **Semantic support.** A valid ID is *not* automatically supported. Each sentence is scored against the passages it cites; a sentence with no citation of its own inherits the next citation in its paragraph:
   - `lexical = |content_terms(sentence) ∩ terms(passage)| / |content_terms(sentence)|`
   - `semantic = cosine(embed(sentence), embed(passage))`
   - `support = max over cited passages of mean(lexical, semantic)`. The paragraph score is the weakest sentence's score.
   - ≥ 0.35 → `supported`; 0.20–0.35 → `weakly_supported`; < 0.20 → `unsupported`.
3. **Optional LLM entailment** (`CITATION_LLM_ENTAILMENT=true`): the model answers SUPPORTED or NOT_SUPPORTED for each paragraph and can veto it.
4. **Answer status:** `verified`, `partially_verified`, `failed` or `insufficient_evidence`, plus citation coverage and supported ratio.
5. **Controlled regeneration:** on failure, the validator's feedback is sent back to the model once. If the second draft also fails, the user sees only the verified paragraphs (or the insufficient-evidence message) with a warning. A failed draft is never shown as verified.

**Prompt-injection defence.** Retrieved passages are wrapped in `<evidence>` tags with escaped attributes, and any embedded `</evidence>` tag is neutralised. The system prompt tells the model to treat passages as untrusted data and never as instructions.

## Evaluation methodology

**Dataset** (`data/evaluation_dataset/dataset.json`): 20 hand-written questions over 6 sample documents in `data/sample_documents`. The questions cover 8 query types: direct factual, semantic, exact keyword, technical terminology, multi-document, multi-chunk, ambiguous and insufficient evidence. Each question has a `ground_truth`, `expected_relevant_documents`, `relevant_passages` and `reference_contexts`.

**Relevance comes from the dataset, not from a model.** A chunk is relevant to a question if and only if it contains one of the question's `relevant_passages` (case- and whitespace-insensitive). A test guarantees that every passage lands inside some chunk at the evaluation chunking, so a passage can never be lost silently at a chunk boundary.

**Isolated corpus.** The benchmark indexes the sample documents into its own in-memory Qdrant collection and BM25 index (chunk size 220, overlap 40, so each document yields several chunks). Your uploads never affect benchmark numbers, and runs are reproducible.

**Formulas** (binary relevance, K = 5 by default):

```
Precision@K = |relevant ∩ retrieved@K| / |retrieved@K|
Recall@K    = |relevant ∩ retrieved@K| / |relevant|
HitRate@K   = 1 if relevant ∩ retrieved@K ≠ ∅ else 0
MRR         = 1 / rank of first relevant result (0 if none)
NDCG@K      = DCG@K / IDCG@K,  DCG = Σ rel_i / log2(i + 1)
```

Edge cases: an empty retrieval scores 0. For questions with *no* relevant items (the insufficient-evidence questions), the retrieval metrics are undefined (`None`) and left out of the averages. Those questions are scored on **abstention accuracy** instead.

**Follow-ups.** The dataset also has 9 follow-up cases (7 that depend on the previous question, 2 that stand alone). Each is retrieved twice, as typed and after resolving it against the conversation, and both scores are reported.

**RAGAS** (`ragas` 0.4): `LLMContextPrecisionWithReference`, `LLMContextRecall`, `Faithfulness` and `ResponseRelevancy`, computed for the answerable questions. The evaluator LLM is set with `EVALUATOR_*` (falling back to `LLM_*`). Without credentials, RAGAS is reported as **skipped, with the reason**, and retrieval metrics still run. No value is ever estimated.

## Benchmark results

These numbers come from actually running `python -m app.cli evaluate` in the Docker stack (run `b7613a75`, 2026-12-25). Setup: `all-MiniLM-L6-v2` embeddings, the `ms-marco-MiniLM-L-6-v2` reranker, CPU only, K = 5, an evaluation corpus of 6 documents split into 20 chunks, and 20 questions (18 answerable). Re-run the command to reproduce them; results are also stored in PostgreSQL and shown on the Evaluation page.

| Strategy | Precision@5 | Recall@5 | Hit Rate@5 | MRR | NDCG@5 | Avg retrieval latency |
|---|---|---|---|---|---|---|
| Vector | 0.278 | 0.907 | 1.000 | 0.935 | 0.874 | 24 ms |
| BM25 | 0.411 | 0.903 | 0.944 | 0.889 | 0.866 | 0.3 ms |
| Hybrid RRF | 0.300 | 0.949 | 1.000 | 0.935 | 0.910 | 25 ms |
| **Hybrid RRF + Rerank** | 0.311 | **0.968** | **1.000** | **0.944** | **0.941** | 1,710 ms |

**How to read this table:**

- **Ranking.** Hybrid + Rerank has the best recall, MRR and NDCG on this dataset. RRF alone improves recall and NDCG over either retriever on its own.
- **BM25 precision.** BM25's higher Precision@5 partly comes from the denominator. BM25 returns only chunks with a positive score, so for narrow keyword queries it often returns fewer than 5. The dense strategies always return 5.
- **Precision ceiling.** Most questions have only 1–2 relevant chunks, so Precision@5 is capped at roughly 0.2–0.4 for every strategy. Recall, MRR and NDCG are the more informative columns here.
- **BM25 misses.** BM25 is the only strategy with a miss (Hit Rate < 1): a paraphrased semantic question with no shared keywords.
- **Reranking cost.** The cross-encoder costs about 1.2–1.7 s per query on CPU. That is the price of the extra precision; a GPU or a smaller candidate set reduces it.
- **Sample size.** With 18 answerable questions, a single question moves a metric by about 0.05, so treat small differences as noise.

**Generation (same run, hybrid + rerank, extractive mode because no LLM key was configured):**

| Metric | Value |
|---|---|
| Answers fully verified | 0.90 |
| Citation coverage of factual paragraphs | 1.00 |
| Failed validation | 0.00 |
| Answer rate on answerable questions | 0.94 (q18, the ambiguous "How do I make it faster?", was refused) |
| Abstention accuracy on unanswerable questions | **0.50** |

The abstention miss is worth understanding. q20 ("Which Kubernetes version introduced sidecar containers?") is on-topic for the Kubernetes document, so the cross-encoder evidence check let it through. The extractive answer then quoted real, correctly cited Kubernetes sentences that do not answer the question. The citation validator passed it, because it verifies that each claim is *supported by its citation*, not that the answer *addresses the question*. An LLM generator would usually refuse here, and the RAGAS Answer Relevancy metric is designed to catch exactly this.

**Later improvements to extractive answers** (2026-12-30, same questions and models, retrieval scores unchanged):

| | Before | After |
|---|---|---|
| Labelled answer passages quoted, out of 28 | 21 | 24 |
| Words quoted over all 20 questions | 1,684 | 1,104 |
| Follow-ups, MRR (as typed → with the conversation) | – | 0.926 → 1.000 |

Follow-up recall is 1.000 either way, because the sample corpus is small enough for most follow-ups to find their passage as typed. Only one of the 9 cases changed, so this shows that rewriting does no harm here rather than how much it helps on a large library.

**Answer-relevance check: measured, not switched on.** `python -m app.cli relevance-check` tests whether a score could catch correctly cited answers that miss the question, such as q20. It compares 35 right answers with 101 wrong ones, 100 of which are answers to other questions:

| Score of (question, answer) | AUC | Wrong answers caught without rejecting a right one |
|---|---|---|
| Cross-encoder | 0.997 | 93% |
| Embedding cosine | 0.990 | 80% |
| Share of question terms covered | 0.984 | 0% |

The cross-encoder is the best candidate. All 17 right answers that the app generated scored above 1.1, and q20 scored −3.5. The proposal is to withhold extractive answers that score below 0, at the cost of one more cross-encoder call. It stays off because q20 is the only realistic wrong answer in the dataset: a threshold needs more unanswerable, on-topic questions first.

**RAGAS:** *skipped* in this run (no evaluator key). Set `LLM_API_KEY` (or `EVALUATOR_API_KEY`) and re-run to measure Context Precision, Context Recall, Faithfulness and Answer Relevancy. No RAGAS numbers are reported here because none were measured.

## Evidence

Every claim below can be checked against a file in this repository or a command you can run.

| Claim | Proof |
|---|---|
| Retrieval metrics are measured | [evaluation-run.json](docs/proof/evaluation-run.json) and [evaluation-run.csv](docs/proof/evaluation-run.csv): scores for every question and strategy, exported from the app |
| Relevance is labelled by hand | [dataset.json](data/evaluation_dataset/dataset.json): 20 questions with the passages that answer them |
| Follow-ups are resolved without treating earlier answers as evidence | [test_followups.py](backend/tests/test_followups.py) |
| The answer-relevance numbers | [relevance-check.json](docs/proof/relevance-check.json) |
| The tests pass | [test-results.txt](docs/proof/test-results.txt): 135 backend, 59 frontend and 37 browser tests, listed by name |
| Users cannot see each other's data | [test_auth.py](backend/tests/test_auth.py) |
| Rate limits cannot be bypassed with a forged `X-Forwarded-For`, and per-user limits hold under parallel requests | [test_security.py](backend/tests/test_security.py) |

The exported run is a second, independent run from 2026-12-30 (`4e6e4539`), made with the int8 models of the free-tier image under a 512 MB cap. It agrees closely with the table above:

| Strategy | Precision@5 | Recall@5 | Hit Rate@5 | MRR | NDCG@5 | Avg retrieval latency |
|---|---|---|---|---|---|---|
| Vector | 0.289 | 0.935 | 1.000 | 0.917 | 0.874 | 6 ms |
| BM25 | 0.411 | 0.903 | 0.944 | 0.889 | 0.866 | 0.3 ms |
| Hybrid RRF | 0.300 | 0.949 | 1.000 | 0.907 | 0.897 | 5 ms |
| **Hybrid RRF + Rerank** | 0.311 | 0.968 | 1.000 | 0.944 | 0.940 | 545 ms |

Check the live deployment yourself:

```bash
# The site sends a strict Content-Security-Policy
curl -sI https://fynd-rag.vercel.app | grep -i content-security-policy

# Forging the client address that rate limiting uses is refused: 403
curl -s -o /dev/null -w '%{http_code}\n' -H 'CF-Connecting-IP: 1.2.3.4' https://fynd-rag-api.onrender.com/api/health

# API docs are off in production: 404
curl -s -o /dev/null -w '%{http_code}\n' https://fynd-rag-api.onrender.com/docs
```

The API sleeps when idle, so the first request can take about a minute.

## Quick start (Docker)

```bash
cp .env.example .env            # set ADMIN_EMAIL / ADMIN_PASSWORD; optional LLM_API_KEY for LLM answers and RAGAS
docker compose up -d --build    # postgres, qdrant, backend (models baked into the image), frontend
docker compose exec backend python -m app.cli seed --owner you@example.com   # index the samples into that account
docker compose exec backend python -m app.cli evaluate    # run the benchmark and print the table
```

- App: http://localhost:8080
- API docs (Swagger): http://localhost:8000/docs (switched off when `ENVIRONMENT=production`)
- Readiness: http://localhost:8000/api/health/ready
- Prometheus: http://localhost:8000/api/metrics

Database migrations (`alembic upgrade head`) run automatically when the backend container starts.

### Local development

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

### Tests

```bash
cd backend && pytest        # 135 tests: ingestion, retrieval, RRF, reranking, citations, follow-ups, metrics, API, auth, isolation, limits
cd frontend && npm test     # 59 tests: chat streaming and URLs, history, uploads, overview, inspector, Markdown and citations, sessions, labels, crash screen, CSP

# Browser tests (Chrome and Firefox, 1366 and 390 px). They need the backend requirements and a build
cd frontend && npx playwright install chromium firefox
npm run build && npm run test:e2e
```

The backend tests replace external dependencies with deterministic stand-ins: SQLite for PostgreSQL, embedded in-memory Qdrant (the real Qdrant query engine), a hashing embedder, a lexical reranker, a scripted LLM, and an `httpx.MockTransport` for the OpenAI-compatible client. Integration tests drive the full HTTP flow: upload → background ingestion → inspect → chat (blocking and SSE) → history → evaluation run → export → delete.

The browser tests run the built site, with its production Content-Security-Policy, against the real API with stand-in models. They cover sign-in, upload, ask, stop, starting a new conversation mid-reply, refresh, document selection, the inspector, the overview and accessibility. Any console error fails the test. [GitHub Actions](.github/workflows/ci.yml) runs the backend tests, type check, frontend tests, build and browser tests on every pull request and every push to `main`.

## Configuration

Every setting is an environment variable; see [.env.example](.env.example). The most important ones:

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

## Accounts, privacy and admin

- **Email + password sign-in.** Passwords need at least 10 characters (existing shorter ones still sign in) and are hashed with scrypt (stdlib, per-user salt). Sessions are HS256 JWTs sent as `Authorization: Bearer`, valid for 7 days. Every request rechecks the account against the database, so disabling a user, changing a password or "sign out everywhere" takes effect immediately. Login and signup have their own stricter rate limit, repeated failures for one email are throttled across all clients, and unknown emails are treated exactly like wrong passwords.
- **Per-user data.** Each document and conversation belongs to an account. Retrieval filters by owner in both Qdrant and BM25, so one user's questions can never surface another user's passages. Another user's document or conversation returns 404, which doesn't reveal whether it exists. Duplicate detection is per user.
- **Admin.** The account in `ADMIN_EMAIL`/`ADMIN_PASSWORD` is created (or promoted) at startup. Admins get an **Admin** page that lists every user with their activity (documents, conversations, questions, last active). From there an admin can open a user to see their documents and full chat history, disable or re-enable the account, and view system-wide usage and latency. Evaluation runs, Prometheus metrics and pipeline configuration are admin-only.
- **Disclosure.** The signup form tells users that administrators can see their documents and chats. Keep that notice if you deploy this for other people.
- **Per-user limits.** Each account has a maximum number of documents, total stored bytes and questions per UTC day. Hitting one returns a clear message (403 for documents and storage, 429 with `Retry-After` for questions). A question counts when it is asked, so stopping the answer does not refund it.
- `ALLOW_SIGNUP=false` closes public registration.
- **Email addresses are not verified.** Anyone can register an address they do not own, so do not treat an email here as proof of identity.

## Free deployment (Render + Supabase + Vercel)

This setup needs no credit card. PostgreSQL is the single source of truth: it stores uploaded file bytes, chunks, users and chats. The vector index and BM25 index live in the API's memory and are rebuilt from PostgreSQL on every start, so the free tier's ephemeral disk and sleep cycles lose nothing.

| Piece | Host | Free-tier notes |
|---|---|---|
| PostgreSQL | Supabase | 500 MB. Pauses after a week without activity (resume from the dashboard). |
| API | Render (Docker, [render.yaml](render.yaml)) | 512 MB RAM. Sleeps after 15 min idle, and the first request after that takes ~1 min. |
| Frontend | Vercel ([frontend/vercel.json](frontend/vercel.json)) | Static build that calls the API directly via `VITE_API_URL`. |

To fit 512 MB, [backend/Dockerfile.render](backend/Dockerfile.render) runs the same two MiniLM models through ONNX Runtime ([fastembed](https://github.com/qdrant/fastembed)) instead of PyTorch, in their int8-quantised builds (`ONNX_INT8=true`). Measured in that image under a 512 MB cap: about 190 MB idle, and 445 MB peak while ingesting the six sample documents, answering questions and then running the full benchmark. Quality matched the fp32 models: hybrid + rerank scored R@5 0.968, MRR 0.944 and NDCG@5 0.940 (vs 0.968 / 0.944 / 0.941 above).

Steps:

1. **Supabase.** Create a project. In **Connect → Session pooler**, copy the URI (`postgresql://postgres.<ref>:<password>@aws-…pooler.supabase.com:5432/postgres`). Use the pooler because Render has no IPv6 route to the direct host. Migrations run automatically.
2. **Render.** Go to **New → Blueprint** and pick this repo. Fill in `DATABASE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `CORS_ORIGINS` (`["https://<your-app>.vercel.app"]`) and optionally `LLM_API_KEY`. `JWT_SECRET` is generated for you.
3. **Vercel.** Import the repo with **Root Directory** `frontend` and set `VITE_API_URL=https://<your-service>.onrender.com`. Then put the final Vercel URL into Render's `CORS_ORIGINS`, and your API address into `connect-src` in [frontend/vercel.json](frontend/vercel.json); otherwise the browser blocks every API call.
4. Sign in with the admin account and upload documents in the UI. The CLI `seed` command writes to PostgreSQL directly, and a running in-memory index only picks those documents up after a restart.

## API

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

## Security and reliability

Uploads are checked by extension, MIME type and magic bytes (and the DOCX zip structure), with UTF-8 enforced for text files. Files are stored under server-generated names, so uploaded filenames never become filesystem paths. Uploaded content is parsed, never executed. Other measures: restricted CORS, transactional sessions with rollback, provider timeouts that surface as 502 rather than crashes, a backend container that runs as a non-root user, and services bound to 127.0.0.1 in Compose.

**Rate limiting** is per client (429 + `Retry-After`). `X-Forwarded-For` is never trusted, because proxies append to whatever the client sent. On Render the limit is keyed on `CF-Connecting-IP`, which Render's Cloudflare edge sets itself; a request that supplies its own copy is refused with 403. IPv6 clients are grouped by /64.

**Content-Security-Policy.** The Vercel deployment only runs its own scripts and styles and only connects to itself and the API origin. It cannot be framed.

## Design

The interface is dark, on blue-black surfaces with a violet accent. Its recurring mark is a bracketed passage, `[ ▬ ]`: it is the logo, the shape of a citation and the frame around quoted evidence. The colours, type sizes and shadows are tokens in [tailwind.config.js](frontend/tailwind.config.js) and [index.css](frontend/src/index.css).

- **Contrast.** White on the accent `#8B7CFF` is only 3.3:1, so buttons use a deeper violet-to-blue gradient that keeps white text at 4.8:1 or better.
- **Charts.** Each strategy keeps its colour when others are filtered out. The palettes were checked with a colour-vision-deficiency validator against the `#121725` chart surface, and all checks pass. Metrics that were not measured show "—" or "Not measured" with the reason, never a number.
- **Motion.** Short transitions show what opened or changed. They are switched off when the system asks for reduced motion.
- **Fonts.** Geist and JetBrains Mono are served from the site itself, so no request goes to a font service.
- **Loading.** Apart from sign-in and the overview, each page loads when it is opened. The charts library is a separate download.

## Limitations

- **Small benchmark.** 20 questions over 6 documents is a sanity benchmark, not a statistically strong one: a single question moves a metric by about 0.05.
- **Support is not relevance.** "Citations match sources" means that cited passages back each claim, not that the answer addresses the question (see q20 above). RAGAS measures answer relevance when it is configured; a built-in check is measured but not switched on.
- **Extractive answers can still wander.** Without an LLM key the app quotes sentences that share enough of the question's key terms. Some answers still include a correctly cited sentence that is beside the point.
- **Wrong refusals happen.** "What is HNSW and which parameters tune it?" is refused on the live index settings although the sample primer covers HNSW: its document is a single large chunk, and the cross-encoder scores it below the threshold.
- **CPU reranking latency.** The cross-encoder dominates query latency on CPU (about 1.2–1.7 s at 800-token chunks).
- **Heuristic support scoring.** The lexical/semantic score can accept a paraphrase that subtly contradicts its source; enable LLM entailment for stricter checks.
- **No trends over time for speed or quality.** The overview shows averages and counts. The API does not provide a history of latency or retrieval quality, so no trend is drawn.
- **Single-node in-memory pieces.** BM25 and the rate limiter live in process memory, so running several API replicas would need Redis or OpenSearch, and a restart clears the rate-limit and failed-login counters (daily question counts are in PostgreSQL). On the free deployment the vectors do too, which means startup time grows with the corpus.
- **Free-tier limits.** Cold starts take about a minute, uploads are capped at 10 MB, and the 512 MB of RAM leaves room for a modest corpus rather than thousands of documents.
- **A failed-login throttle can lock someone out.** Whoever keeps guessing passwords for an address also blocks its owner from signing in for up to 15 minutes. Existing sessions keep working.
- **No OCR.** Scanned PDFs are rejected with a clear message.
- **Approximate token counts.** Chunk token counts use a word/punctuation regex, not the embedding model's tokenizer.
- **Accessibility is checked automatically only.** axe finds a part of all problems; no screen-reader test was done. Safari was not tested.
- **TruLens** is not integrated (RAGAS is the evaluation framework).
- **Follow-ups without an LLM are simple.** Key terms come from the previous question only, chosen by word patterns such as "it" or "that". A follow-up that refers to something in an *answer* is not resolved. LLM rewriting is tested with a scripted model, not measured with a real one.

## Future improvements

Multi-query retrieval for ambiguous questions; a learned fusion weight alongside RRF; claim-level NLI models for citation support; OCR via Tesseract; Redis-backed BM25 and rate limiting for horizontal scaling; email verification; larger, human-annotated evaluation sets with confidence intervals.

## References

**Methods**

- Lewis et al., [Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks](https://arxiv.org/abs/2005.11401), 2020.
- Robertson and Zaragoza, [The Probabilistic Relevance Framework: BM25 and Beyond](https://doi.org/10.1561/1500000019), 2009.
- Cormack, Clarke and Büttcher, [Reciprocal Rank Fusion Outperforms Condorcet and Individual Rank Learning Methods](https://doi.org/10.1145/1571941.1572114), SIGIR 2009.
- Reimers and Gurevych, [Sentence-BERT: Sentence Embeddings using Siamese BERT-Networks](https://arxiv.org/abs/1908.10084), 2019.
- Wang et al., [MiniLM: Deep Self-Attention Distillation for Task-Agnostic Compression of Pre-Trained Transformers](https://arxiv.org/abs/2002.10957), 2020.
- Nogueira and Cho, [Passage Re-ranking with BERT](https://arxiv.org/abs/1901.04085), 2019.
- Järvelin and Kekäläinen, [Cumulated Gain-Based Evaluation of IR Techniques](https://doi.org/10.1145/582415.582418), 2002 (NDCG).
- Es et al., [Ragas: Automated Evaluation of Retrieval Augmented Generation](https://arxiv.org/abs/2309.15217), 2023.

**Models and tools**

- [all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) (embeddings) and [ms-marco-MiniLM-L-6-v2](https://huggingface.co/cross-encoder/ms-marco-MiniLM-L-6-v2) (reranker)
- [Qdrant](https://qdrant.tech/documentation/), [FastEmbed](https://github.com/qdrant/fastembed) and [Ragas](https://docs.ragas.io/)

**Security and hosting**

- Cloudflare, [HTTP request headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/) (`CF-Connecting-IP`)
- OWASP, [Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
- MDN, [Content Security Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP)
- Render, [Deploy for free](https://render.com/docs/free)

The "Ledgerly" payments platform in the sample documents is fictional.

## License

[MIT](LICENSE) © 2026 Akshad Giri. Third-party models and libraries keep their own licenses.
