import { useState } from "react";
import { Search } from "lucide-react";
import { api } from "@/services/api";
import { PageHeader } from "@/components/Layout";
import { Button, Card, Input, Select } from "@/components/ui/primitives";
import { InspectorPanel } from "@/features/inspector/InspectorPanel";
import { STRATEGY_LABEL } from "@/lib/utils";
import type { Mode, RetrievalTrace } from "@/types/api";

export default function Inspector() {
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<Mode>("hybrid_rerank");
  const [p, setP] = useState({ vector_top_k: 10, bm25_top_k: 10, rrf_k: 60, final_top_k: 5 });
  const [trace, setTrace] = useState<RetrievalTrace | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(e?: React.FormEvent) {
    e?.preventDefault();
    if (!q.trim()) return;
    setBusy(true); setErr(null);
    try { setTrace(await api.inspect(q, mode, p)); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <div>
      <PageHeader title="Retrieval Inspector" description="Run retrieval without generation and see vector, BM25, RRF and cross-encoder stages side by side." />
      <div className="space-y-4 p-6">
        <Card className="p-4">
          <form onSubmit={run} className="flex flex-wrap items-end gap-3">
            <div className="min-w-[16rem] flex-1"><label className="text-xs text-muted-foreground">Query</label><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. GW_FAILOVER_SECONDARY" /></div>
            <div><label className="text-xs text-muted-foreground">Mode</label><Select value={mode} onChange={(e) => setMode(e.target.value as Mode)} className="block">{Object.entries(STRATEGY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></div>
            {(Object.keys(p) as (keyof typeof p)[]).map((k) => (
              <div key={k} className="w-24"><label className="text-xs text-muted-foreground">{k.replace(/_/g, " ")}</label>
                <Input type="number" min={k === "rrf_k" ? 0 : 1} value={p[k]} onChange={(e) => setP({ ...p, [k]: Number(e.target.value) })} /></div>
            ))}
            <Button type="submit" disabled={busy}><Search />{busy ? "Running…" : "Inspect"}</Button>
          </form>
          {err && <p className="mt-2 text-sm text-red-300">{err}</p>}
        </Card>
        <Card className="p-4"><InspectorPanel trace={trace} /></Card>
      </div>
    </div>
  );
}
