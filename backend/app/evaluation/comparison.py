"""Compare strategies within a run and runs against each other."""

from __future__ import annotations

RETRIEVAL_KEYS = ("precision@{k}", "recall@{k}", "hit_rate@{k}", "mrr", "ndcg@{k}")


def strategy_table(run_metrics: dict, k: int) -> list[dict]:
    rows = []
    for strategy, agg in (run_metrics.get("retrieval") or {}).items():
        row = {"strategy": strategy}
        for key in RETRIEVAL_KEYS:
            name = key.format(k=k)
            row[name] = agg.get(name)
        row["avg_latency_ms"] = agg.get("avg_latency_ms")
        rows.append(row)
    return rows


def best_strategy(run_metrics: dict, metric: str) -> str | None:
    """Only reports a winner that is actually measured; ties return None."""
    scores = {s: a.get(metric) for s, a in (run_metrics.get("retrieval") or {}).items() if a.get(metric) is not None}
    if not scores:
        return None
    top = max(scores.values())
    winners = [s for s, v in scores.items() if v == top]
    return winners[0] if len(winners) == 1 else None


def compare_runs(runs: list[dict]) -> dict:
    """runs: [{id, created_at, configuration, metrics}] -> per-metric series and deltas vs the first run."""
    if not runs:
        return {"runs": [], "deltas": {}}
    base = runs[0]
    deltas: dict = {}
    for run in runs[1:]:
        d: dict = {}
        for strategy, agg in (run["metrics"].get("retrieval") or {}).items():
            base_agg = (base["metrics"].get("retrieval") or {}).get(strategy, {})
            d[strategy] = {
                m: round(v - base_agg[m], 4)
                for m, v in agg.items()
                if isinstance(v, (int, float)) and isinstance(base_agg.get(m), (int, float))
            }
        deltas[run["id"]] = d
    return {
        "baseline_run_id": base["id"],
        "runs": [{"id": r["id"], "created_at": r["created_at"], "configuration": r["configuration"],
                  "retrieval": r["metrics"].get("retrieval"), "ragas": r["metrics"].get("ragas"),
                  "generation": r["metrics"].get("generation")} for r in runs],
        "deltas": deltas,
    }
