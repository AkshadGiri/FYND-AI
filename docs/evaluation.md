# Evaluation

[← Back to the README](../README.md)

## Methodology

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
| Retrieval metrics are measured | [evaluation-run.json](proof/evaluation-run.json) and [evaluation-run.csv](proof/evaluation-run.csv): scores for every question and strategy, exported from the app |
| Relevance is labelled by hand | [dataset.json](../data/evaluation_dataset/dataset.json): 20 questions with the passages that answer them |
| Follow-ups are resolved without treating earlier answers as evidence | [test_followups.py](../backend/tests/test_followups.py) |
| The answer-relevance numbers | [relevance-check.json](proof/relevance-check.json) |
| The tests pass | [test-results.txt](proof/test-results.txt): 135 backend, 59 frontend and 37 browser tests, listed by name |
| Users cannot see each other's data | [test_auth.py](../backend/tests/test_auth.py) |
| Rate limits cannot be bypassed with a forged `X-Forwarded-For`, and per-user limits hold under parallel requests | [test_security.py](../backend/tests/test_security.py) |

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
