import { useState } from "react";
import { Loader2, Search } from "lucide-react";
import { api } from "@/services/api";
import { PageBody, PageHeader } from "@/components/Layout";
import { Button, Card, ErrorNote, Input, Select } from "@/components/ui/primitives";
import { Explain } from "@/components/ui/tooltip";
import { InspectorPanel } from "@/features/inspector/InspectorPanel";
import { STRATEGY_LABEL } from "@/lib/utils";
import type { Mode, RetrievalTrace } from "@/types/api";

const NUMBERS = {
  vector_top_k: { label: "Vector results", help: "How many passages the search by meaning returns.", min: 1, max: 100 },
  bm25_top_k: { label: "BM25 results", help: "How many passages the keyword search returns.", min: 1, max: 100 },
  rrf_k: { label: "RRF k", help: "Dampens the top ranks when the lists are combined. A larger k makes the difference between rank 1 and rank 5 smaller. 60 is the usual value.", min: 0, max: 1000 },
  final_top_k: { label: "Final results", help: "How many passages are passed on as evidence.", min: 1, max: 20 },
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
      <PageHeader title="Retrieval Inspector" description="Follow a query through every retrieval stage and see why each passage was chosen or left out. No answer is written." />
      <PageBody>
        <Card className="p-4 sm:p-5">
          <form onSubmit={run} noValidate className="flex flex-wrap items-start gap-x-3 gap-y-4">
            <Field id="query" label="Query" error={invalid.query} className="w-full">
              {(a) => <div className="flex gap-2"><Input {...a} className="h-11 text-base md:text-base" value={q} onChange={(e) => setQ(e.target.value)} placeholder="A question, or an exact term such as an error code" /><Button type="submit" className="h-11 px-5" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Search />}{busy ? "Running…" : "Inspect"}</Button></div>}
            </Field>
            <Field id="mode" label="Mode" className="w-full sm:w-44">
              {(a) => <Select {...a} value={mode} onChange={(e) => setMode(e.target.value as Mode)} className="block w-full">{Object.entries(STRATEGY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}
            </Field>
            {PARAMS.map((k) => (
              <Field key={k} id={k} label={NUMBERS[k].label} help={NUMBERS[k].help} error={invalid[k]} className="w-[calc(50%-0.375rem)] sm:w-36">
                {(a) => <Input {...a} type="number" inputMode="numeric" min={NUMBERS[k].min} max={NUMBERS[k].max} value={p[k]} onChange={(e) => setP({ ...p, [k]: e.target.value })} />}
              </Field>
            ))}
          </form>
          {err && <ErrorNote className="mt-4">Couldn't run the query: {err}</ErrorNote>}
        </Card>
        <Card className="p-4 sm:p-6"><InspectorPanel trace={trace} /></Card>
      </PageBody>
    </div>
  );
}

interface FieldProps { id: string; "aria-invalid"?: true; "aria-describedby"?: string }
function Field({ id, label, help, error, className, children }: { id: string; label: string; help?: string; error?: string; className?: string; children: (a: FieldProps) => React.ReactNode }) {
  const full = `inspect-${id}`;
  return (
    <div className={className}>
      <div className="mb-1.5 flex h-5 items-center gap-1 text-meta text-muted-foreground"><label htmlFor={full}>{label}</label>{help && <Explain term={label}>{help}</Explain>}</div>
      {children({ id: full, ...(error ? { "aria-invalid": true, "aria-describedby": `${full}-error` } : {}) })}
      {error && <p id={`${full}-error`} className="mt-1 text-xs text-bad">{error}</p>}
    </div>
  );
}
