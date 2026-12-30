import { Fragment, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Explain } from "@/components/ui/tooltip";
import { Empty } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import type { ChunkBase, RetrievalTrace } from "@/types/api";

interface Cell { rank: number; score: number | null; bar: number }
interface Stage { key: string; label: string; help: string; color: string; ran: boolean; cells: Map<string, Cell>; digits: number }

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

/** Where every passage stood after each stage. Exported for tests. */
export function stages(t: RetrievalTrace): { cols: Stage[]; rows: ChunkBase[] } {
  const top = (xs: number[]) => Math.max(...xs, 1e-9);
  const bm = top(t.bm25_results.map((r) => r.score)), rrf = top(t.fused_results.map((r) => r.rrf_score));
  const cols: Stage[] = [
    { key: "vector", label: "Vector", digits: 3, color: "bg-[var(--series-1)]", ran: t.mode !== "bm25", cells: new Map(t.vector_results.map((r) => [r.chunk_id, { rank: r.rank, score: r.score, bar: Math.max(0, r.score) }])),
      help: "Cosine similarity between the meaning of the query and of the passage. 1 means the same direction. The bar runs from 0 to 1." },
    { key: "bm25", label: "BM25", digits: 2, color: "bg-[var(--series-2)]", ran: t.mode !== "vector", cells: new Map(t.bm25_results.map((r) => [r.chunk_id, { rank: r.rank, score: r.score, bar: r.score / bm }])),
      help: "Keyword score: rare words that match exactly count most. It has no fixed maximum, so the bar compares with the best passage of this query." },
    { key: "rrf", label: "RRF", digits: 4, color: "bg-[var(--series-3)]", ran: t.mode.startsWith("hybrid"), cells: new Map(t.fused_results.map((r) => [r.chunk_id, { rank: r.rank, score: r.rrf_score, bar: r.rrf_score / rrf }])),
      help: "Reciprocal Rank Fusion combines both lists using ranks only, because the two kinds of score can't be added. The bar compares with the best passage of this query." },
    { key: "rerank", label: "Reranker", digits: 2, color: "bg-[var(--series-4)]", ran: t.mode === "hybrid_rerank" && t.reranked_results.length > 0, cells: new Map(t.reranked_results.map((r, i) => [r.chunk_id, { rank: r.rerank_rank ?? i + 1, score: r.rerank_score, bar: r.rerank_score == null ? 0 : sigmoid(r.rerank_score) }])),
      help: "A cross-encoder reads the query and the passage together. Scores can be negative. The bar shows the score on a 0 to 1 scale (its sigmoid)." },
  ];
  const last = [...cols].reverse().find((c) => c.ran && c.cells.size);
  const final = new Map(t.final_context.map((c, i) => [c.chunk_id, i]));
  const rows = new Map<string, ChunkBase>();
  for (const r of [...t.final_context, ...t.reranked_results, ...t.fused_results, ...t.vector_results, ...t.bm25_results]) if (!rows.has(r.chunk_id)) rows.set(r.chunk_id, r);
  const order = (r: ChunkBase) => final.get(r.chunk_id) ?? 1000 + (last?.cells.get(r.chunk_id)?.rank ?? 1000);
  return { cols, rows: [...rows.values()].sort((a, b) => order(a) - order(b)) };
}

/** One row per passage, one column per stage: reading across shows what each stage changed. */
export function StageMatrix({ trace }: { trace: RetrievalTrace }) {
  const [open, setOpen] = useState<string | null>(null);
  const { cols, rows } = stages(trace);
  const final = new Map(trace.final_context.map((c, i) => [c.chunk_id, i + 1]));
  if (!rows.length) return <Empty title="No passages were found">Try other words, or check that your documents are indexed.</Empty>;
  return (
    <div role="region" aria-label="Rank of each passage at every stage" tabIndex={0} className="scrollbar-thin relative overflow-x-auto rounded-lg border border-border">
      <table className="w-full min-w-[40rem] sm:min-w-[46rem] table-fixed text-left text-sm">
        <thead className="bg-elevated text-meta text-muted-foreground">
          <tr><th className="w-40 px-4 sm:w-[32%] py-2.5 font-medium">Passage</th>
            {cols.map((c) => <th key={c.key} className="px-3 font-medium"><span className="flex items-center gap-1">{c.label}<Explain term={c.label}>{c.help}</Explain></span></th>)}
            <th className="w-28 px-3 font-medium">Sent as</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const n = final.get(r.chunk_id), expanded = open === r.chunk_id;
            return (
              <Fragment key={r.chunk_id}>
                <tr className={cn("border-t border-border transition-colors", n ? "bg-brand/5" : "text-muted-foreground")}>
                  <td className="p-0">
                    <button aria-expanded={expanded} onClick={() => setOpen(expanded ? null : r.chunk_id)} className="flex w-full items-center gap-2 px-3 py-3 text-left sm:px-4 hover:bg-elevated">
                      <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", !expanded && "-rotate-90")} />
                      <span className="min-w-0"><span className="block truncate font-medium" title={r.document_name}>{r.document_name}</span><span className="block text-meta text-muted-foreground">{r.page_number ? `Page ${r.page_number}` : `Chunk ${r.chunk_index + 1}`}</span></span>
                    </button></td>
                  {cols.map((c) => {
                    const cell = c.cells.get(r.chunk_id);
                    return (
                      <td key={c.key} className="px-3">
                        {!c.ran ? <span className="text-meta text-muted-foreground">Not used</span> : !cell ? <span className="text-meta text-muted-foreground">Not found</span> : (
                          <div className="max-w-28"><div className="flex items-baseline justify-between gap-2 tabular-nums"><span className="font-medium">#{cell.rank}</span><span className="text-meta text-muted-foreground">{cell.score?.toFixed(c.digits) ?? "n/a"}</span></div>
                            <div aria-hidden className="mt-1 h-1 rounded-full bg-muted"><div className={cn("h-1 rounded-full", c.color)} style={{ width: `${Math.min(100, Math.max(2, cell.bar * 100))}%` }} /></div></div>
                        )}
                      </td>
                    );
                  })}
                  <td className="px-3">{n ? <span className="cite-chip h-6 min-w-7">[{n}]</span> : <span className="text-meta text-muted-foreground">Left out</span>}</td>
                </tr>
                {expanded && <tr className="bg-sidebar"><td colSpan={6} className="px-4 pb-4 pt-3"><blockquote className="bracketed max-w-[80ch] whitespace-pre-wrap break-words px-5 py-3 leading-relaxed text-foreground">{r.content}</blockquote></td></tr>}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
