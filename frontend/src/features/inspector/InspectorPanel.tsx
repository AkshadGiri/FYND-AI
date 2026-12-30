import type { FusedChunk, RetrievalTrace, ScoredChunk } from "@/types/api";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge, Empty } from "@/components/ui/primitives";
import { STRATEGY_LABEL, fmt, fmtMs } from "@/lib/utils";
import { Layers } from "lucide-react";

const Snippet = ({ text }: { text: string }) => <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">{text}</p>;
const Where = ({ c }: { c: { document_name: string; page_number: number | null; chunk_index: number } }) => (
  <span className="truncate text-xs text-foreground">{c.document_name}<span className="text-muted-foreground"> · {c.page_number ? `p.${c.page_number}` : `chunk ${c.chunk_index + 1}`}</span></span>
);

function ScoredTable({ rows, scoreLabel, digits = 4 }: { rows: ScoredChunk[]; scoreLabel: string; digits?: number }) {
  if (!rows.length) return <Empty title="No results for this stage" />;
  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.chunk_id} className="grid grid-cols-[2.5rem_1fr_6rem] gap-3 rounded-md border border-border p-3">
          <span className="font-mono text-sm text-muted-foreground">#{r.rank}</span>
          <div className="min-w-0 space-y-1"><Where c={r} /><Snippet text={r.content} /></div>
          <div className="text-right"><div className="font-mono text-sm">{r.score.toFixed(digits)}</div><div className="text-[11px] text-muted-foreground">{scoreLabel}</div></div>
        </div>
      ))}
    </div>
  );
}

function FusedTable({ rows, showRerank }: { rows: FusedChunk[]; showRerank?: boolean }) {
  if (!rows.length) return <Empty title="No results for this stage" />;
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={r.chunk_id} className="grid grid-cols-[2.5rem_1fr_auto] gap-3 rounded-md border border-border p-3">
          <span className="font-mono text-sm text-muted-foreground">#{showRerank ? r.rerank_rank ?? i + 1 : r.rank}</span>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Where c={r} />
              {r.sources.map((s) => <Badge key={s} tone={s === "vector" ? "primary" : "neutral"}>{s}</Badge>)}
            </div>
            <Snippet text={r.content} />
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-right font-mono text-[11px]">
            {showRerank && <><span className="text-muted-foreground">rerank</span><span className="text-foreground">{fmt(r.rerank_score)}</span></>}
            <span className="text-muted-foreground">RRF</span><span>{r.rrf_score ? r.rrf_score.toFixed(5) : "—"}</span>
            {showRerank && <><span className="text-muted-foreground">RRF rank</span><span>{r.rank}</span></>}
            <span className="text-muted-foreground">vec rank</span><span>{r.vector_rank ?? "—"}</span>
            <span className="text-muted-foreground">bm25 rank</span><span>{r.bm25_rank ?? "—"}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

export function InspectorPanel({ trace }: { trace: RetrievalTrace | null }) {
  if (!trace) return <Empty icon={<Layers className="size-6" />} title="No retrieval yet">Ask a question to see every stage of the pipeline.</Empty>;
  const t = trace.timings_ms;
  return (
    <div className="space-y-4">
      <div className="rounded-md border border-border bg-background p-3">
        <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Original query</div>
        <div className="mt-1 text-sm">{trace.original_query ?? trace.query}</div>
        {trace.rewrite && <>
          <div className="mt-3 text-[11px] uppercase tracking-wide text-muted-foreground">
            Rewritten query · {trace.rewrite === "llm" ? "by the LLM, from the conversation" : "key terms added from the previous question"}
          </div>
          <div className="mt-1 text-sm">{trace.query}</div>
        </>}
        <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
          <Badge tone="primary">{STRATEGY_LABEL[trace.mode]}</Badge>
          {Object.entries(t).map(([k, v]) => <span key={k} className="font-mono">{k.replace(/_/g, " ")}: {fmtMs(v)}</span>)}
        </div>
      </div>
      <Tabs defaultValue="final">
        <TabsList>
          <TabsTrigger value="vector">Vector ({trace.vector_results.length})</TabsTrigger>
          <TabsTrigger value="bm25">BM25 ({trace.bm25_results.length})</TabsTrigger>
          <TabsTrigger value="rrf">RRF ({trace.fused_results.length})</TabsTrigger>
          <TabsTrigger value="rerank">Cross-encoder ({trace.reranked_results.length})</TabsTrigger>
          <TabsTrigger value="final">Final LLM context ({trace.final_context.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="vector"><ScoredTable rows={trace.vector_results} scoreLabel="cosine" /></TabsContent>
        <TabsContent value="bm25"><ScoredTable rows={trace.bm25_results} scoreLabel="BM25" digits={3} /></TabsContent>
        <TabsContent value="rrf"><FusedTable rows={trace.fused_results} /></TabsContent>
        <TabsContent value="rerank"><FusedTable rows={trace.reranked_results} showRerank /></TabsContent>
        <TabsContent value="final">
          <p className="mb-2 text-xs text-muted-foreground">Exactly these passages, numbered as shown, were sent to the generator as evidence.</p>
          <div className="space-y-2">
            {trace.final_context.map((c, i) => (
              <div key={c.chunk_id} className="rounded-md border border-border p-3">
                <div className="mb-1 flex items-center gap-2"><span className="font-mono text-xs font-semibold text-primary">[{i + 1}]</span><Where c={c} /></div>
                <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">{c.content}</p>
              </div>
            ))}
            {!trace.final_context.length && <Empty title="Nothing reached the generator" />}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
