# How it works

[← Back to the README](../README.md)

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

## Accounts, privacy and admin

- **Email + password sign-in.** Passwords need at least 10 characters (existing shorter ones still sign in) and are hashed with scrypt (stdlib, per-user salt). Sessions are HS256 JWTs sent as `Authorization: Bearer`, valid for 7 days. Every request rechecks the account against the database, so disabling a user, changing a password or "sign out everywhere" takes effect immediately. Login and signup have their own stricter rate limit, repeated failures for one email are throttled across all clients, and unknown emails are treated exactly like wrong passwords.
- **Per-user data.** Each document and conversation belongs to an account. Retrieval filters by owner in both Qdrant and BM25, so one user's questions can never surface another user's passages. Another user's document or conversation returns 404, which doesn't reveal whether it exists. Duplicate detection is per user.
- **Admin.** The account in `ADMIN_EMAIL`/`ADMIN_PASSWORD` is created (or promoted) at startup. Admins get an **Admin** page that lists every user with their activity (documents, conversations, questions, last active). From there an admin can open a user to see their documents and full chat history, disable or re-enable the account, and view system-wide usage and latency. Evaluation runs, Prometheus metrics and pipeline configuration are admin-only.
- **Disclosure.** The signup form tells users that administrators can see their documents and chats. Keep that notice if you deploy this for other people.
- **Per-user limits.** Each account has a maximum number of documents, total stored bytes and questions per UTC day. Hitting one returns a clear message (403 for documents and storage, 429 with `Retry-After` for questions). A question counts when it is asked, so stopping the answer does not refund it.
- `ALLOW_SIGNUP=false` closes public registration.
- **Email addresses are not verified.** Anyone can register an address they do not own, so do not treat an email here as proof of identity.

## Security and reliability

Uploads are checked by extension, MIME type and magic bytes (and the DOCX zip structure), with UTF-8 enforced for text files. Files are stored under server-generated names, so uploaded filenames never become filesystem paths. Uploaded content is parsed, never executed. Other measures: restricted CORS, transactional sessions with rollback, provider timeouts that surface as 502 rather than crashes, a backend container that runs as a non-root user, and services bound to 127.0.0.1 in Compose.

**Rate limiting** is per client (429 + `Retry-After`). `X-Forwarded-For` is never trusted, because proxies append to whatever the client sent. On Render the limit is keyed on `CF-Connecting-IP`, which Render's Cloudflare edge sets itself; a request that supplies its own copy is refused with 403. IPv6 clients are grouped by /64.

**Content-Security-Policy.** The Vercel deployment only runs its own scripts and styles and only connects to itself and the API origin. It cannot be framed.

## Design

The interface is dark, on blue-black surfaces with a violet accent. Its recurring mark is a bracketed passage, `[ ▬ ]`: it is the logo, the shape of a citation and the frame around quoted evidence. The colours, type sizes and shadows are tokens in [tailwind.config.js](../frontend/tailwind.config.js) and [index.css](../frontend/src/index.css).

- **Contrast.** White on the accent `#8B7CFF` is only 3.3:1, so buttons use a deeper violet-to-blue gradient that keeps white text at 4.8:1 or better.
- **Charts.** Each strategy keeps its colour when others are filtered out. The palettes were checked with a colour-vision-deficiency validator against the `#121725` chart surface, and all checks pass. Metrics that were not measured show "—" or "Not measured" with the reason, never a number.
- **Motion.** Short transitions show what opened or changed. They are switched off when the system asks for reduced motion.
- **Fonts.** Geist and JetBrains Mono are served from the site itself, so no request goes to a font service.
- **Loading.** Apart from sign-in and the overview, each page loads when it is opened. The charts library is a separate download.
