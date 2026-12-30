import { useEffect, useMemo, useState } from "react";
import { Download, FlaskConical, Play } from "lucide-react";
import { api } from "@/services/api";
import { useAsync } from "@/hooks/useAsync";
import { PageBody, PageHeader } from "@/components/Layout";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Select } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/StatusBadge";
import { StrategyBars, TrendLines } from "@/components/charts";
import { SkeletonRows } from "@/components/ui/skeleton";
import { strategyChartData } from "@/lib/strategyChart";
import { STRATEGY_LABEL, cn, fmt } from "@/lib/utils";
import type { EvaluationRun, EvaluationRunDetail, Page } from "@/types/api";

const ALL = ["vector", "bm25", "hybrid", "hybrid_rerank"];
const running = (p: Page<EvaluationRun>) => p.items.some((r) => r.status === "pending" || r.status === "running");

function MetricCell({ label, value, note }: { label: string; value: number | null | undefined; note?: string }) {
  const measured = value !== null && value !== undefined;
  return (
    <div className="rounded-md border border-border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("mt-1 text-xl font-semibold tabular-nums tracking-tight", !measured && "text-muted-foreground")}>{measured ? value.toFixed(3) : "—"}</div>
      <div className="mt-0.5 text-xs text-muted-foreground">{measured ? "measured" : note ?? "not measured"}</div>
    </div>
  );
}

export default function Evaluation() {
  const runs = useAsync(() => api.runs(), [], running, 2000);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<EvaluationRunDetail | null>(null);
  const [strategies, setStrategies] = useState<string[]>(ALL);
  const [topK, setTopK] = useState(5);
  const [withGen, setWithGen] = useState(true);
  const [focus, setFocus] = useState("hybrid_rerank");
  const [onlyFailed, setOnlyFailed] = useState(false);
  const [trendMetric, setTrendMetric] = useState("mrr");
  const [err, setErr] = useState<string | null>(null);

  const completed = useMemo(() => (runs.data?.items ?? []).filter((r) => r.status === "completed"), [runs.data]);
  const current = runs.data?.items.find((r) => r.id === selected) ?? runs.data?.items[0];
  useEffect(() => {
    if (current && current.status === "completed" && detail?.id !== current.id) api.run(current.id).then(setDetail);
  }, [current?.id, current?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  async function start() {
    setErr(null);
    try {
      const genStrategy = strategies.includes("hybrid_rerank") ? "hybrid_rerank" : strategies[strategies.length - 1];
      const r = await api.startRun({ strategies, top_k: topK, include_generation: withGen, generation_strategy: genStrategy });
      setSelected(r.id); runs.reload();
    } catch (e) { setErr((e as Error).message); }
  }

  const m = detail?.metrics;
  const k = m?.k ?? 5;
  const agg = m?.retrieval?.[focus];
  const ragas = m?.ragas;
  const ragasNote = ragas?.status === "completed" ? undefined : `${ragas?.status ?? "n/a"}${ragas?.reason ? `: ${ragas.reason}` : ""}`;
  const rows = (detail?.results ?? []).filter((r) => r.strategy === focus)
    .filter((r) => !onlyFailed || (r.retrieval_metrics[`hit_rate@${k}`] === 0) || r.ragas_metrics.answer_status === "failed");

  const trendKey = trendMetric === "mrr" ? "mrr" : `${trendMetric}@${k}`;
  const trend = [...completed].reverse().map((r, i) => ({ label: `#${i + 1}`, ...Object.fromEntries(ALL.map((s) => [s, (r.metrics.retrieval?.[s]?.[trendKey] as number) ?? null])) }));

  return (
    <div>
      <PageHeader title="Evaluation" description="Dataset-grounded retrieval metrics for every strategy, plus RAGAS when an evaluator LLM is configured. No value is ever estimated."
        actions={current && current.status === "completed" && (<>
          <Button variant="outline" size="sm" onClick={() => api.exportRun(current.id, "csv")}><Download />CSV</Button>
          <Button variant="outline" size="sm" onClick={() => api.exportRun(current.id, "json")}><Download />JSON</Button>
        </>)} />
      <PageBody>
        <Card className="p-4">
          <div className="flex flex-wrap items-end gap-4">
            <div><div className="mb-1.5 text-xs text-muted-foreground">Strategies</div>
              <div className="flex flex-wrap gap-1.5">{ALL.map((s) => (
                <button key={s} aria-pressed={strategies.includes(s)} onClick={() => setStrategies((x) => x.includes(s) ? x.filter((y) => y !== s) : [...x, s])}
                  className={cn("h-9 rounded-md border px-3 text-sm transition-colors", strategies.includes(s) ? "border-brand bg-brand/15 text-foreground" : "border-border-strong text-muted-foreground hover:text-foreground")}>{STRATEGY_LABEL[s]}</button>
              ))}</div></div>
            <div><div className="mb-1.5 text-xs text-muted-foreground">K</div><Select aria-label="K" value={topK} onChange={(e) => setTopK(Number(e.target.value))}>{[1, 3, 5, 10].map((v) => <option key={v}>{v}</option>)}</Select></div>
            <label className="flex items-center gap-2 h-9 text-sm text-muted-foreground"><input type="checkbox" className="accent-brand" checked={withGen} onChange={(e) => setWithGen(e.target.checked)} />Generate answers (+ RAGAS)</label>
            <Button onClick={start} disabled={!strategies.length || (runs.data ? running(runs.data) : false)}><Play />Run benchmark</Button>
            {err && <span role="alert" className="text-sm text-bad">{err}</span>}
          </div>
        </Card>

        <div className="grid gap-5 xl:grid-cols-[18rem_1fr]">
          <Card className="h-fit">
            <CardHeader><CardTitle>Run history</CardTitle></CardHeader>
            <CardContent className="space-y-1">
              {!runs.data && !runs.error && <SkeletonRows label="Loading runs" rows={3} className="h-14" />}
              {runs.error && <p role="alert" className="text-sm text-bad">{runs.error}</p>}
              {runs.data && !runs.data.items.length && <Empty icon={<FlaskConical className="size-5" />} title="No runs yet" />}
              {runs.data?.items.map((r) => (
                <button key={r.id} onClick={() => setSelected(r.id)}
                  className={cn("w-full rounded-md border px-3 py-2 text-left", r.id === current?.id ? "border-brand/60 bg-brand/10" : "border-transparent hover:bg-elevated")}>
                  <div className="flex items-center justify-between gap-2"><span className="font-mono text-xs">{r.id.slice(0, 8)}</span><StatusBadge job status={r.status} /></div>
                  <div className="mt-1 text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString()} · K={String(r.configuration.top_k)} · {(r.configuration.strategies as string[]).length} strategies</div>
                  {r.error && <div className="mt-1 text-xs text-bad">{r.error}</div>}
                </button>
              ))}
            </CardContent>
          </Card>

          <div className="min-w-0 space-y-5">
            {!m ? <Card><Empty title={current && current.status !== "completed" ? "Run in progress…" : "Select a completed run"} /></Card> : (<>
              <Card>
                <CardHeader>
                  <CardTitle>Metrics</CardTitle>
                  <Select aria-label="Strategy shown" value={focus} onChange={(e) => setFocus(e.target.value)}>{Object.keys(m.retrieval).map((s) => <option key={s} value={s}>{STRATEGY_LABEL[s]}</option>)}</Select>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                    <MetricCell label={`Precision@${k}`} value={agg?.[`precision@${k}`] as number} />
                    <MetricCell label={`Recall@${k}`} value={agg?.[`recall@${k}`] as number} />
                    <MetricCell label={`Hit Rate@${k}`} value={agg?.[`hit_rate@${k}`] as number} />
                    <MetricCell label="MRR" value={agg?.mrr as number} />
                    <MetricCell label={`NDCG@${k}`} value={agg?.[`ndcg@${k}`] as number} />
                  </div>
                  <div>
                    <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">RAGAS ({String(m.generation.strategy ?? "—")}) <StatusBadge job status={ragas?.status} /></div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <MetricCell label="Context Precision" value={ragas?.context_precision as number} note={ragasNote} />
                      <MetricCell label="Context Recall" value={ragas?.context_recall as number} note={ragasNote} />
                      <MetricCell label="Faithfulness" value={ragas?.faithfulness as number} note={ragasNote} />
                      <MetricCell label="Answer Relevancy" value={ragas?.answer_relevancy as number} note={ragasNote} />
                    </div>
                  </div>
                  {m.follow_ups?.status === "completed" && (
                    <p className="text-xs text-muted-foreground">
                      Follow-up questions ({m.follow_ups.cases}, resolved {m.follow_ups.method === "llm" ? "by the LLM" : "with key terms"}): Recall@{k}{" "}
                      <span className="font-mono text-foreground">{fmt(m.follow_ups.without_context?.[`recall@${k}`] as number, 3)} → {fmt(m.follow_ups.with_context?.[`recall@${k}`] as number, 3)}</span>, MRR{" "}
                      <span className="font-mono text-foreground">{fmt(m.follow_ups.without_context?.mrr as number, 3)} → {fmt(m.follow_ups.with_context?.mrr as number, 3)}</span> (as typed → with the conversation)
                    </p>
                  )}
                  {m.generation.status === "completed" && (
                    <div className="flex flex-wrap gap-1.5 text-xs">
                      <Badge tone="primary">generation: {String(m.generation.mode)}</Badge>
                      <Badge>citations match {fmt(m.generation.verified_rate as number, 2)}</Badge>
                      <Badge>citation coverage {fmt(m.generation.citation_coverage as number, 2)}</Badge>
                      <Badge>abstention accuracy {fmt(m.generation.abstention_accuracy as number, 2)}</Badge>
                      <Badge>answer rate (answerable) {fmt(m.generation.answer_rate_on_answerable as number, 2)}</Badge>
                    </div>
                  )}
                </CardContent>
              </Card>

              <div className="grid gap-5 2xl:grid-cols-2">
                <Card><CardHeader><CardTitle>Strategies compared, this run</CardTitle></CardHeader><CardContent><StrategyBars {...strategyChartData(m)} /></CardContent></Card>
                <Card>
                  <CardHeader><CardTitle>Trend across completed runs</CardTitle>
                    <Select aria-label="Trend metric" value={trendMetric} onChange={(e) => setTrendMetric(e.target.value)}>{["precision", "recall", "hit_rate", "ndcg", "mrr"].map((x) => <option key={x}>{x}</option>)}</Select></CardHeader>
                  <CardContent>{trend.length > 1 ? <TrendLines data={trend} strategies={ALL.filter((s) => trend.some((t) => (t as Record<string, unknown>)[s] != null))} /> : <Empty title="Needs at least two completed runs" />}</CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader className="flex-wrap">
                  <CardTitle>Question by question: {STRATEGY_LABEL[focus]}</CardTitle>
                  <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={onlyFailed} onChange={(e) => setOnlyFailed(e.target.checked)} />Failures only (miss@K or failed validation)</label>
                </CardHeader>
                <div tabIndex={0} role="region" aria-label="Per-question results" className="relative scrollbar-thin overflow-x-auto">
                <table className="w-full min-w-[44rem] text-xs">
                  <thead className="text-left text-muted-foreground"><tr className="border-y border-border">
                    <th className="px-4 py-2 font-medium">Question</th><th className="px-2 font-medium">Type</th><th className="px-2 font-medium">P@{k}</th><th className="px-2 font-medium">R@{k}</th><th className="px-2 font-medium">MRR</th><th className="px-2 font-medium">NDCG</th><th className="px-2 font-medium">Faith.</th><th className="px-4 font-medium">Answer</th></tr></thead>
                  <tbody>
                    {rows.map((r) => {
                      const rm = r.retrieval_metrics as Record<string, number | null | string>;
                      const miss = rm[`hit_rate@${k}`] === 0;
                      return (
                        <tr key={r.id} className={cn("border-b border-border align-top", miss && "bg-bad/5")}>
                          <td className="px-4 py-2"><span className="font-mono text-muted-foreground">{r.question_id}</span> {r.question}
                            <div className="mt-1 flex flex-wrap gap-1">{r.retrieved_chunks.map((c, i) => <span key={i} title={c.content} className={cn("rounded px-1 font-mono text-xs", c.relevant ? "bg-good/15 text-good" : "bg-muted text-muted-foreground")}>{c.document_name.split(".")[0]}#{c.chunk_index}</span>)}</div></td>
                          <td className="px-2 py-2 text-muted-foreground">{String(rm.query_type).replace(/_/g, " ")}</td>
                          {[`precision@${k}`, `recall@${k}`, "mrr", `ndcg@${k}`].map((x) => <td key={x} className="px-2 py-2 font-mono">{fmt(rm[x] as number, 2)}</td>)}
                          <td className="px-2 py-2 font-mono">{fmt(r.ragas_metrics.faithfulness as number, 2)}</td>
                          <td className="px-4 py-2">{r.ragas_metrics.answer_status ? <StatusBadge status={String(r.ragas_metrics.answer_status)} /> : <span className="text-muted-foreground">—</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                </div>
                {!rows.length && <Empty title="No rows match" />}
              </Card>

              <Card><CardHeader><CardTitle>Configuration</CardTitle></CardHeader>
                <CardContent><pre className="overflow-x-auto rounded-md bg-background p-3 font-mono text-xs text-muted-foreground">{JSON.stringify({ dataset: detail?.dataset_version, corpus: m.corpus, ...detail?.configuration }, null, 2)}</pre>
                  {Object.keys(m.dataset_warnings ?? {}).length > 0 && <p className="mt-2 text-xs text-warn">Dataset warnings: {JSON.stringify(m.dataset_warnings)}</p>}</CardContent></Card>
            </>)}
          </div>
        </div>
      </PageBody>
    </div>
  );
}
