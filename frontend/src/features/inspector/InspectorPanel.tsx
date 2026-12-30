import { ChevronRight, ScanSearch } from "lucide-react";
import type { FusedChunk, RetrievalTrace, ScoredChunk } from "@/types/api";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge, Empty } from "@/components/ui/primitives";
import { StageMatrix } from "@/features/inspector/StageMatrix";
import { STRATEGY_LABEL, cn, fmt, fmtMs, plural } from "@/lib/utils";

const Where = ({ c }: { c: { document_name: string; page_number: number | null; chunk_index: number } }) => (
  <span className="min-w-0 break-words text-sm font-medium">{c.document_name}<span className="font-normal text-muted-foreground">, {c.page_number ? `page ${c.page_number}` : `chunk ${c.chunk_index + 1}`}</span></span>
);

type Row = ScoredChunk | FusedChunk;
/** One stage as a ranked list; `facts` are the numbers that stage worked with. */
function Ranked({ rows, rank, facts }: { rows: Row[]; rank: (r: Row, i: number) => number; facts: (r: Row) => [string, string][] }) {
  if (!rows.length) return <Empty title="No results for this stage">This retrieval mode doesn't use it, or it found nothing.</Empty>;
  return (
    <ol className="space-y-2">
      {rows.map((r, i) => (
        <li key={r.chunk_id} className="flex gap-4 rounded-lg border border-border p-4">
          <span className="w-7 shrink-0 text-section tabular-nums text-primary">#{rank(r, i)}</span>
          <div className="min-w-0 flex-1">
            <Where c={r} />
            <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-meta">{facts(r).map(([k, v]) => <div key={k} className="flex gap-1.5"><dt className="text-muted-foreground">{k}</dt><dd className="tabular-nums">{v}</dd></div>)}</dl>
            <p className="mt-2 line-clamp-3 break-words text-sm leading-relaxed text-muted-foreground">{r.content}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
const fusedFacts = (r: Row): [string, string][] => { const f = r as FusedChunk; return [["RRF", f.rrf_score ? f.rrf_score.toFixed(5) : "n/a"], ["vector rank", String(f.vector_rank ?? "not found")], ["BM25 rank", String(f.bm25_rank ?? "not found")]]; };

/** The route the query took: how many passages each stage produced, and how long it needed. */
function Pipeline({ t }: { t: RetrievalTrace }) {
  const ms = t.timings_ms;
  const steps = [
    ["Vector search", t.vector_results.length, ms.vector_search != null ? ms.vector_search + (ms.embedding ?? 0) : null],
    ["BM25 search", t.bm25_results.length, ms.bm25_search], ["Rank fusion", t.fused_results.length, ms.rrf],
    ["Reranking", t.reranked_results.length, ms.reranking], ["Final context", t.final_context.length, ms.retrieval_total],
  ] as [string, number, number | null | undefined][];
  return (
    <ol className="grid gap-1.5 sm:flex sm:flex-wrap sm:gap-x-0 sm:gap-y-2">
      {steps.map(([label, n, time], i) => {
        const used = time != null, final = i === steps.length - 1;
        return (
          <li key={label} className="flex items-center">
            {i > 0 && <ChevronRight aria-hidden className="mx-2 hidden size-4 shrink-0 text-muted-foreground/60 sm:block" />}
            <div className={cn("flex w-full items-baseline justify-between gap-3 rounded-lg border px-3 py-2 sm:block sm:w-auto", final ? "border-brand/50 bg-brand/10" : used ? "border-border-strong bg-elevated" : "border-dashed border-border-strong")}>
              <div className={cn("text-sm font-medium", !used && "text-muted-foreground")}>{label}</div>
              <div className="text-meta tabular-nums text-muted-foreground">{!used ? "Not used" : `${plural(n, "passage")}, ${final ? "total " : ""}${time < 1 ? "under 1 ms" : fmtMs(time)}`}</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function InspectorPanel({ trace: t }: { trace: RetrievalTrace | null }) {
  if (!t) return <Empty icon={<ScanSearch className="size-7 text-primary" />} title="Run a query to see how the evidence is chosen">Each passage is ranked by meaning, by exact words, by both together, and finally by a model that reads it next to your query.</Empty>;
  return (
    <div className="animate-fade-in space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h2 className="break-words text-section">{t.original_query ?? t.query}</h2><Badge tone="primary">{STRATEGY_LABEL[t.mode]}</Badge></div>
        {t.rewrite && <p className="mt-1.5 text-sm text-muted-foreground">Searched for <span className="font-medium text-foreground">{t.query}</span>, {t.rewrite === "llm" ? "rewritten by the LLM from the conversation" : "with key terms added from the previous question"}.</p>}
      </div>
      <Pipeline t={t} />
      <Tabs defaultValue="compare">
        <TabsList>
          <TabsTrigger value="compare">Compare stages</TabsTrigger>
          <TabsTrigger value="vector">Vector ({t.vector_results.length})</TabsTrigger>
          <TabsTrigger value="bm25">BM25 ({t.bm25_results.length})</TabsTrigger>
          <TabsTrigger value="rrf">RRF ({t.fused_results.length})</TabsTrigger>
          <TabsTrigger value="rerank">Reranker ({t.reranked_results.length})</TabsTrigger>
          <TabsTrigger value="final">Final context ({t.final_context.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="compare"><StageMatrix key={`${t.query}-${t.mode}`} trace={t} /></TabsContent>
        <TabsContent value="vector"><Ranked rows={t.vector_results} rank={(r) => r.rank} facts={(r) => [["cosine similarity", (r as ScoredChunk).score.toFixed(4)]]} /></TabsContent>
        <TabsContent value="bm25"><Ranked rows={t.bm25_results} rank={(r) => r.rank} facts={(r) => [["BM25 score", (r as ScoredChunk).score.toFixed(3)]]} /></TabsContent>
        <TabsContent value="rrf"><Ranked rows={t.fused_results} rank={(r) => r.rank} facts={fusedFacts} /></TabsContent>
        <TabsContent value="rerank"><Ranked rows={t.reranked_results} rank={(r, i) => (r as FusedChunk).rerank_rank ?? i + 1} facts={(r) => [["reranker score", fmt((r as FusedChunk).rerank_score)], ["rank before", String(r.rank)], ...fusedFacts(r)]} /></TabsContent>
        <TabsContent value="final">
          <p className="mb-3 text-sm text-muted-foreground">Exactly these passages, numbered as shown, are what an answer is written from.</p>
          <ol className="space-y-3">
            {t.final_context.map((c, i) => (
              <li key={c.chunk_id} className="rounded-lg border border-border p-4">
                <div className="mb-3 flex items-center gap-2.5"><span className="cite-chip min-w-7">[{i + 1}]</span><Where c={c} /></div>
                <blockquote className="bracketed max-w-[85ch] whitespace-pre-wrap break-words px-5 py-3 text-sm leading-relaxed">{c.content}</blockquote>
              </li>
            ))}
          </ol>
          {!t.final_context.length && <Empty title="Nothing reached the generator" />}
        </TabsContent>
      </Tabs>
    </div>
  );
}
