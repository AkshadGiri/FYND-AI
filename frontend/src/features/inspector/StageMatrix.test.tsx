import { fireEvent, render, screen, within } from "@testing-library/react";
import { StageMatrix, stages } from "./StageMatrix";
import type { FusedChunk, RetrievalTrace, ScoredChunk } from "@/types/api";

const base = (id: string) => ({ chunk_id: id, document_id: "d", document_name: `${id}.md`, content: `text of ${id}`, chunk_index: 0, page_number: null, metadata: {} });
const scored = (id: string, rank: number, score: number): ScoredChunk => ({ ...base(id), rank, score, method: "x" });
const fused = (id: string, rank: number, rrf: number, rr: number | null, rrRank: number | null): FusedChunk => ({ ...base(id), rank, rrf_score: rrf, vector_rank: null, vector_score: null, bm25_rank: null, bm25_score: null, rerank_score: rr, rerank_rank: rrRank, sources: [] });
const trace = (over: Partial<RetrievalTrace> = {}): RetrievalTrace => ({ query: "q", mode: "hybrid_rerank", config: {}, timings_ms: {},
  vector_results: [scored("a", 1, 0.8), scored("b", 2, 0.5)], bm25_results: [scored("c", 1, 8), scored("b", 2, 4)],
  fused_results: [fused("b", 1, 0.03, null, null), fused("a", 2, 0.016, null, null), fused("c", 3, 0.016, null, null)],
  reranked_results: [fused("c", 3, 0.016, 2, 1), fused("a", 2, 0.016, 0, 2), fused("b", 1, 0.03, -9, 3)], final_context: [fused("c", 3, 0.016, 2, 1), fused("a", 2, 0.016, 0, 2)], ...over });

it("orders passages by the final result and keeps each stage's own rank and score", () => {
  const { cols, rows } = stages(trace());
  expect(rows.map((r) => r.chunk_id)).toEqual(["c", "a", "b"]);
  const cell = (k: string, id: string) => cols.find((c) => c.key === k)!.cells.get(id);
  expect(cell("vector", "c")).toBeUndefined();
  expect(cell("bm25", "b")).toEqual({ rank: 2, score: 4, bar: 0.5 });
  expect(cell("rerank", "a")).toEqual({ rank: 2, score: 0, bar: 0.5 });
});

it("tells apart stages that were not used and passages that a stage did not find", () => {
  render(<StageMatrix trace={trace({ mode: "vector", bm25_results: [], fused_results: [], reranked_results: [], final_context: [fused("a", 1, 0, null, null)] })} />);
  const [, a] = screen.getAllByRole("row");
  expect(within(a).getAllByText("Not used")).toHaveLength(3);
  expect(within(a).getByText("[1]")).toBeInTheDocument();
  expect(screen.queryByText("text of a")).not.toBeInTheDocument();
  fireEvent.click(within(a).getByRole("button", { expanded: false }));
  expect(screen.getByText("text of a")).toBeInTheDocument();
});
