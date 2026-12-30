<div align="center">

# FYND RAG

**Ask your documents a question. Get an answer that shows its proof.**

[![Live demo](https://img.shields.io/badge/live_demo-fynd--rag.vercel.app-7c5cff)](https://fynd-rag.vercel.app)
[![License](https://img.shields.io/badge/license-MIT-7c5cff)](LICENSE)
![Python](https://img.shields.io/badge/python-3.12%2B-3776AB?logo=python&logoColor=white)
![React](https://img.shields.io/badge/react-19-149ECA?logo=react&logoColor=white)
![Tests](https://img.shields.io/badge/tests-231_passing_locally-35C995)

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/citation.png">
  <img src="docs/images/demo.gif" alt="A user asks what error PAY-4012 means and gets a cited answer. Clicking the citation opens the source passage. The follow-up question Is it retryable? is answered from the same source, and the retrieval inspector shows how each passage was ranked." width="880">
</picture>

<sub>Recorded from the real app with its free-tier search models and no LLM key. The documents are fictional samples.</sub>

</div>

## Why

A basic "chat with your PDF" app fails in three ways:

- **It finds the wrong passage.** Searching by meaning misses exact codes such as `PAY-4012`. Searching by keyword misses paraphrases.
- **Its citations are decoration.** The answer cites `[2]`, but passage 2 never says that.
- **Nobody measured it.** There is no evidence that one search setup is better than another.

FYND RAG searches both ways and lets a second model re-rank the results. It then checks every citation against the passage it points to, and says so when your documents don't hold enough evidence. Search quality is [measured](#results) on a fixed set of questions, and the numbers are in this repository.

## Try it in your browser

**[fynd-rag.vercel.app](https://fynd-rag.vercel.app)** needs nothing installed. Create an account, upload a PDF, Word, text or Markdown file, and ask about it. No file at hand? Use one from [data/sample_documents](data/sample_documents).

- The free server sleeps when nobody uses it, so the first request can take about a minute.
- Administrators of the demo can see uploaded documents and chats. Don't upload anything private.

## How it works

```mermaid
flowchart LR
    Q([Question]) --> V[Vector search<br/>by meaning]
    Q --> B[BM25 search<br/>by exact words]
    V --> F[Rank fusion]
    B --> F
    F --> R[Cross-encoder<br/>re-ranks the best]
    R --> E{Enough<br/>evidence?}
    E -- no --> N([Says it can't answer])
    E -- yes --> A[Write the answer<br/>with citations]
    A --> C{Do the sources<br/>support it?}
    C -- yes --> O([Verified answer])
    C -- no --> T[Retry once, then keep<br/>only verified parts]
```

| | |
|---|---|
| **Four search modes** | Vector, BM25, hybrid (Reciprocal Rank Fusion) and hybrid with re-ranking. Switch between them for each question. |
| **Checked citations** | Every factual paragraph needs a citation. Each one is tested: does the source exist, and does it support the claim? |
| **Evidence beside the answer** | Click a citation to read the exact passage in its context. |
| **Retrieval inspector** | See the rank and score of every passage at every stage, and which ones reached the answer. |
| **Follow-up questions** | "Is it retryable?" is understood from the conversation. Earlier answers are never used as evidence. |
| **Private to each account** | Search only covers the signed-in user's own documents. |
| **No paid services needed** | Search models run locally. Without an LLM key, answers quote your documents word for word. |

The details are in [How it works](docs/how-it-works.md): architecture, formulas, citation validation, accounts and security.

## Screenshots

![Research overview: totals, activity per day, how the answers held up, and recent documents](docs/images/overview.png)

| | |
|---|---|
| ![Evidence panel](docs/images/citation.png) **Evidence.** The cited passage opens beside the answer. | ![Retrieval inspector](docs/images/inspector.png) **Retrieval inspector.** Each passage's rank and score at every stage. |
| ![Evaluation page](docs/images/evaluation.png) **Evaluation.** All four search modes on the same questions. | ![Documents page](docs/images/documents.png) **Documents.** Upload, search, filter and open your files. |

<details>
<summary><b>On a phone</b></summary>

![Four phone screens: overview, chat, retrieval inspector and documents](docs/images/mobile.png)

</details>

## Quick start

You need [Docker](https://docs.docker.com/get-docker/).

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

To work on the code or run the tests, see [Development](docs/development.md). To host it for free on Render, Supabase and Vercel, see [Free deployment](docs/deployment.md).

## Results

20 hand-written questions over 6 sample documents, 18 of them answerable, scored on the top 5 passages:

| Search mode | Recall@5 | MRR | NDCG@5 | Average time |
|---|---|---|---|---|
| Vector | 0.907 | 0.935 | 0.874 | 24 ms |
| BM25 | 0.903 | 0.889 | 0.866 | 0.3 ms |
| Hybrid | 0.949 | 0.935 | 0.910 | 25 ms |
| **Hybrid + re-ranking** | **0.968** | **0.944** | **0.941** | 1,710 ms |

Re-ranking finds the most relevant passages and is by far the slowest on a CPU. The set is small: one question moves a score by about 0.05, so treat small gaps as noise.

It also has a known weak spot: of the 2 questions the documents can't answer, it correctly refused only 1. The other got a correctly cited quote that missed the question.

[Evaluation](docs/evaluation.md) explains the method, lists every metric and links the raw data, so you can check each claim or run it again.

## Documentation

| Page | What it covers |
|---|---|
| [How it works](docs/how-it-works.md) | Architecture, retrieval, citation validation, accounts, security, design |
| [Evaluation](docs/evaluation.md) | Dataset, formulas, full results, evidence for each claim |
| [Development](docs/development.md) | Local setup, tests, every important setting |
| [Free deployment](docs/deployment.md) | Render, Supabase and Vercel, step by step |
| [API](docs/api.md) | Endpoints, access rules and error format |

## Limits

- **Small benchmark.** 20 questions over 6 documents is a sanity benchmark, not a statistically strong one: a single question moves a metric by about 0.05.
- **Support is not relevance.** "Citations match sources" means that cited passages back each claim, not that the answer addresses the question (see q20 in [Evaluation](docs/evaluation.md)). RAGAS measures answer relevance when it is configured; a built-in check is measured but not switched on.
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

<details>
<summary><h2>References</h2></summary>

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

</details>

## License

[MIT](LICENSE) © 2026 Akshad Giri. Third-party models and libraries keep their own licenses.
