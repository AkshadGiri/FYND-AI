import type { RunMetrics } from "@/types/api";

/** One row per metric, one key per strategy. Kept apart from the charts so that Recharts can load on demand. */
export function strategyChartData(m: RunMetrics) {
  const k = m.k;
  const keys = [[`precision@${k}`, `P@${k}`], [`recall@${k}`, `R@${k}`], [`hit_rate@${k}`, `Hit@${k}`], ["mrr", "MRR"], [`ndcg@${k}`, `NDCG@${k}`]];
  const strategies = Object.keys(m.retrieval).filter((s) => m.retrieval[s].status === "completed");
  const data = keys.map(([key, label]) => ({ metric: label, ...Object.fromEntries(strategies.map((s) => [s, m.retrieval[s][key] as number | null])) }));
  return { data, strategies };
}
