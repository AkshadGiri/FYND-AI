import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

export const fmt = (v: number | null | undefined, digits = 3) =>
  v === null || v === undefined || Number.isNaN(v) ? "—" : v.toFixed(digits);

export const fmtMs = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${v.toFixed(0)} ms`;

export const fmtBytes = (b: number) =>
  b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`;

export const STRATEGY_LABEL: Record<string, string> = {
  vector: "Vector",
  bm25: "BM25",
  hybrid: "Hybrid RRF",
  hybrid_rerank: "Hybrid + Rerank",
};

// fixed order → fixed color: an entity keeps its color regardless of which strategies are shown
export const STRATEGY_COLOR: Record<string, string> = {
  vector: "var(--series-1)",
  bm25: "var(--series-2)",
  hybrid: "var(--series-3)",
  hybrid_rerank: "var(--series-4)",
};

export const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

export const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
