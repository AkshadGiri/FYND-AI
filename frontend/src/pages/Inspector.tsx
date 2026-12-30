import { useState } from "react";
import { Search } from "lucide-react";
import { api } from "@/services/api";
import { PageHeader } from "@/components/Layout";
import { Button, Card, Input, Select } from "@/components/ui/primitives";
import { InspectorPanel } from "@/features/inspector/InspectorPanel";
import { STRATEGY_LABEL } from "@/lib/utils";
import type { Mode, RetrievalTrace } from "@/types/api";

const NUMBERS = {
  vector_top_k: { label: "Vector results", min: 1, max: 100 },
  bm25_top_k: { label: "BM25 results", min: 1, max: 100 },
  rrf_k: { label: "RRF k", min: 0, max: 1000 },
  final_top_k: { label: "Final results", min: 1, max: 20 },
};
type Param = keyof typeof NUMBERS;
const PARAMS = Object.keys(NUMBERS) as Param[];

export default function Inspector() {
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<Mode>("hybrid_rerank");
  const [p, setP] = useState<Record<Param, string>>({ vector_top_k: "10", bm25_top_k: "10", rrf_k: "60", final_top_k: "5" });
  const [invalid, setInvalid] = useState<Partial<Record<Param | "query", string>>>({});
  const [trace, setTrace] = useState<RetrievalTrace | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(e?: React.FormEvent) {
    e?.preventDefault();
    const bad: typeof invalid = {};
    if (!q.trim()) bad.query = "Enter something to search for";
    for (const k of PARAMS) {
      const { min, max } = NUMBERS[k];
      if (!/^\d+$/.test(p[k]) || Number(p[k]) < min || Number(p[k]) > max) bad[k] = `Enter a whole number from ${min} to ${max}`;
    }
    setInvalid(bad);
    const first = Object.keys(bad)[0];
    if (first) { document.getElementById(`inspect-${first}`)?.focus(); return; }
    setBusy(true); setErr(null);
    try { setTrace(await api.inspect(q, mode, Object.fromEntries(PARAMS.map((k) => [k, Number(p[k])])))); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <div>
      <PageHeader title="Retrieval Inspector" description="Run retrieval without generation and see vector, BM25, RRF and cross-encoder stages side by side." />
      <div className="space-y-4 p-6">
        <Card className="p-4">
          <form onSubmit={run} noValidate className="flex flex-wrap items-start gap-3">
            <Field id="query" label="Query" error={invalid.query} className="min-w-[14rem] flex-1">
              {(a) => <Input {...a} value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. GW_FAILOVER_SECONDARY" />}
            </Field>
            <Field id="mode" label="Mode">
              {(a) => <Select {...a} value={mode} onChange={(e) => setMode(e.target.value as Mode)} className="block">{Object.entries(STRATEGY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}
            </Field>
            {PARAMS.map((k) => (
              <Field key={k} id={k} label={NUMBERS[k].label} error={invalid[k]} className="w-28">
                {(a) => <Input {...a} type="number" inputMode="numeric" min={NUMBERS[k].min} max={NUMBERS[k].max} value={p[k]} onChange={(e) => setP({ ...p, [k]: e.target.value })} />}
              </Field>
            ))}
            <Button type="submit" className="mt-5" disabled={busy}><Search />{busy ? "Running…" : "Inspect"}</Button>
          </form>
          {err && <p role="alert" className="mt-2 text-sm text-red-300">{err}</p>}
        </Card>
        <Card className="p-4"><InspectorPanel trace={trace} /></Card>
      </div>
    </div>
  );
}

interface FieldProps { id: string; "aria-invalid"?: true; "aria-describedby"?: string }
function Field({ id, label, error, className, children }: { id: string; label: string; error?: string; className?: string; children: (a: FieldProps) => React.ReactNode }) {
  const full = `inspect-${id}`;
  return (
    <div className={className}>
      <label htmlFor={full} className="mb-1 block text-xs text-muted-foreground">{label}</label>
      {children({ id: full, ...(error ? { "aria-invalid": true, "aria-describedby": `${full}-error` } : {}) })}
      {error && <p id={`${full}-error`} className="mt-1 text-xs text-red-300">{error}</p>}
    </div>
  );
}
