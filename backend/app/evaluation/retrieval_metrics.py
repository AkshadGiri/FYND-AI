"""Retrieval metrics, implemented independently of any framework.

Relevance is binary and comes from the evaluation dataset (never model opinion).

    Precision@K = |relevant ∩ retrieved@K| / |retrieved@K|
    Recall@K    = |relevant ∩ retrieved@K| / |relevant|
    HitRate@K   = 1 if any relevant item is in retrieved@K else 0
    MRR         = 1 / rank of first relevant item (0 if none)
    NDCG@K      = DCG@K / IDCG@K,  DCG = Σ rel_i / log2(i + 1)

Edge cases (explicit):
* empty retrieval            -> precision 0, recall 0 (if relevant items exist), hit 0, mrr 0, ndcg 0
* zero relevant items        -> recall / hit / mrr / ndcg are undefined (None) and excluded from averages;
                                precision is also None because "no relevant items exist" questions are
                                answerability tests, not retrieval tests.
"""

from __future__ import annotations

import math
from statistics import mean


def precision_at_k(retrieved: list[str], relevant: set[str], k: int) -> float | None:
    if not relevant:
        return None
    top = retrieved[:k]
    if not top:
        return 0.0
    return sum(1 for r in top if r in relevant) / len(top)


def recall_at_k(retrieved: list[str], relevant: set[str], k: int) -> float | None:
    if not relevant:
        return None
    return len(set(retrieved[:k]) & relevant) / len(relevant)


def hit_rate_at_k(retrieved: list[str], relevant: set[str], k: int) -> float | None:
    if not relevant:
        return None
    return 1.0 if set(retrieved[:k]) & relevant else 0.0


def reciprocal_rank(retrieved: list[str], relevant: set[str], k: int | None = None) -> float | None:
    if not relevant:
        return None
    for i, r in enumerate(retrieved[:k] if k else retrieved, start=1):
        if r in relevant:
            return 1.0 / i
    return 0.0


def ndcg_at_k(retrieved: list[str], relevant: set[str], k: int) -> float | None:
    if not relevant:
        return None
    seen: set[str] = set()
    dcg = 0.0
    for i, r in enumerate(retrieved[:k], start=1):
        if r in relevant and r not in seen:
            dcg += 1.0 / math.log2(i + 1)
            seen.add(r)
    idcg = sum(1.0 / math.log2(i + 1) for i in range(1, min(len(relevant), k) + 1))
    return dcg / idcg if idcg else 0.0


def compute_all(retrieved: list[str], relevant: set[str], k: int) -> dict[str, float | None]:
    return {
        f"precision@{k}": precision_at_k(retrieved, relevant, k),
        f"recall@{k}": recall_at_k(retrieved, relevant, k),
        f"hit_rate@{k}": hit_rate_at_k(retrieved, relevant, k),
        "mrr": reciprocal_rank(retrieved, relevant, k),
        f"ndcg@{k}": ndcg_at_k(retrieved, relevant, k),
    }


def aggregate(rows: list[dict[str, float | None]]) -> dict[str, float | None]:
    """Mean of each metric over questions where it is defined."""
    keys = {k for r in rows for k in r}
    out: dict[str, float | None] = {}
    for k in sorted(keys):
        vals = [r[k] for r in rows if r.get(k) is not None]
        out[k] = round(mean(vals), 4) if vals else None
    out["evaluated_questions"] = max((sum(1 for r in rows if r.get(k) is not None) for k in keys), default=0)
    return out
