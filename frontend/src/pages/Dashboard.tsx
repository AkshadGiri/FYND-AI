import { Link } from "react-router-dom";
import { Activity, Database, FileText, MessageSquare, Timer } from "lucide-react";
import { api } from "@/services/api";
import { useAsync } from "@/hooks/useAsync";
import { PageHeader } from "@/components/Layout";
import { Card, CardContent, CardHeader, CardTitle, Empty, Badge } from "@/components/ui/primitives";
import { StrategyBars } from "@/components/charts";
import { STRATEGY_LABEL, fmt, fmtMs } from "@/lib/utils";
import type { RunMetrics } from "@/types/api";

function Tile({ label, value, hint, icon }: { label: string; value: React.ReactNode; hint?: string; icon?: React.ReactNode }) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">{icon}{label}</div>
      <div className="mt-2 font-mono text-2xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-1 text-[11px] text-muted-foreground">{hint}</div>}
    </Card>
  );
}

export function strategyChartData(m: RunMetrics) {
  const k = m.k;
  const keys = [[`precision@${k}`, `P@${k}`], [`recall@${k}`, `R@${k}`], [`hit_rate@${k}`, `Hit@${k}`], ["mrr", "MRR"], [`ndcg@${k}`, `NDCG@${k}`]];
  const strategies = Object.keys(m.retrieval).filter((s) => m.retrieval[s].status === "completed");
  const data = keys.map(([key, label]) => ({ metric: label, ...Object.fromEntries(strategies.map((s) => [s, m.retrieval[s][key] as number | null])) }));
  return { data, strategies };
}

export default function Dashboard() {
  const { data: s, error } = useAsync(api.stats, []);
  const ev = s?.latest_evaluation?.metrics;
  const best = ev?.retrieval?.hybrid_rerank ?? ev?.retrieval?.hybrid;
  const k = ev?.k ?? 5;
  const ragas = ev?.ragas;
  return (
    <div>
      <PageHeader title="Dashboard" description="Corpus, usage, latency and the latest measured evaluation." />
      <div className="space-y-6 p-6">
        {error && <Card className="p-4 text-sm text-red-300">Backend unreachable: {error}</Card>}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Tile label="Documents" value={s?.documents ?? "—"} icon={<FileText className="size-3.5" />} />
          <Tile label="Indexed chunks" value={s?.chunks ?? "—"} icon={<Database className="size-3.5" />} />
          <Tile label="Questions asked" value={s?.questions ?? "—"} icon={<MessageSquare className="size-3.5" />} />
          <Tile label="Avg retrieval latency" value={fmtMs(s?.avg_retrieval_latency_ms)} icon={<Timer className="size-3.5" />} />
          <Tile label="Avg generation latency" value={fmtMs(s?.avg_generation_latency_ms)} icon={<Activity className="size-3.5" />}
            hint={s && !s.llm_configured ? "Extractive mode (no LLM key)" : undefined} />
        </div>

        {s && !s.is_admin && (
          <Card className="p-5 text-sm">
            <div className="font-medium">Your private research workspace</div>
            <p className="mt-1 text-muted-foreground">
              <Link className="text-primary hover:underline" to="/documents">Upload documents</Link>, then ask questions in{" "}
              <Link className="text-primary hover:underline" to="/chat">Research Chat</Link>. Every answer cites the passages it came from, and the{" "}
              <Link className="text-primary hover:underline" to="/inspector">Retrieval Inspector</Link> shows how each strategy ranked them.
            </p>
          </Card>
        )}
        {s?.is_admin && <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile label={`Precision@${k}${best ? ` · ${STRATEGY_LABEL[ev?.retrieval?.hybrid_rerank ? "hybrid_rerank" : "hybrid"]}` : ""}`} value={fmt(best?.[`precision@${k}`] as number)} />
          <Tile label={`Recall@${k}`} value={fmt(best?.[`recall@${k}`] as number)} />
          <Tile label="Faithfulness (RAGAS)" value={ragas?.status === "completed" ? fmt(ragas.faithfulness as number) : "—"}
            hint={ragas && ragas.status !== "completed" ? `Not measured: ${ragas.reason ?? ragas.status}` : undefined} />
          <Tile label="Latest evaluation run" value={s?.latest_evaluation ? new Date(s.latest_evaluation.created_at).toLocaleDateString() : "—"}
            hint={s?.latest_evaluation ? `${ev?.questions} questions · ${ev?.corpus.chunks} chunks` : "No completed run yet"} />
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader><CardTitle>Retrieval strategy comparison (latest run)</CardTitle>
              {s?.latest_evaluation && <Link className="text-xs text-primary hover:underline" to="/evaluation">Details →</Link>}</CardHeader>
            <CardContent>
              {ev ? <StrategyBars {...strategyChartData(ev)} /> : <Empty title="No evaluation yet"><Link className="text-primary" to="/evaluation">Run the benchmark</Link> to populate this chart with measured results.</Empty>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Pipeline stage latency (rolling avg)</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {s && Object.keys(s.stage_latency_ms).length ? Object.entries(s.stage_latency_ms).sort((a, b) => b[1] - a[1]).map(([k2, v]) => {
                const max = Math.max(...Object.values(s.stage_latency_ms));
                return (
                  <div key={k2} className="text-xs">
                    <div className="flex justify-between"><span className="text-muted-foreground">{k2.replace(/_/g, " ")}</span><span className="font-mono">{fmtMs(v)}</span></div>
                    <div className="mt-1 h-1.5 rounded-full bg-muted"><div className="h-1.5 rounded-full bg-primary/70" style={{ width: `${Math.max(2, (v / max) * 100)}%` }} /></div>
                  </div>
                );
              }) : <Empty title="No traffic since startup" />}
              {s && Object.keys(s.validation_statuses).length > 0 && (
                <div className="flex flex-wrap gap-1.5 border-t border-border pt-3">
                  {Object.entries(s.validation_statuses).map(([k2, v]) => <Badge key={k2}>{k2.replace(/_/g, " ")}: {v}</Badge>)}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
        </>}
      </div>
    </div>
  );
}
