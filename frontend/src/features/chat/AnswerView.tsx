import type { Citation, Validation } from "@/types/api";
import { PARA_STATUS } from "@/components/StatusBadge";
import { cn } from "@/lib/utils";

/** Renders an answer paragraph-by-paragraph with clickable [n] citations and a per-paragraph validation marker. */
export function AnswerView({ text, citations, validation, onCite }: {
  text: string; citations: Citation[]; validation?: Validation | null; onCite: (c: Citation) => void;
}) {
  const byId = new Map(citations.map((c) => [c.id, c]));
  const paras = validation?.paragraphs?.length ? validation.paragraphs.map((p) => ({ text: p.text, v: p })) : text.split(/\n\s*\n/).filter(Boolean).map((t) => ({ text: t, v: null }));
  return (
    <div className="space-y-3 text-[15px] leading-relaxed">
      {paras.map((p, i) => {
        const st = p.v ? PARA_STATUS[p.v.status] : null;
        return (
          <div key={i} className="group relative pl-4">
            {st && (
              <span title={`${st.label}${p.v?.support_score != null ? ` · support ${p.v.support_score.toFixed(2)}` : ""}${p.v?.issues.length ? ` · ${p.v.issues.join("; ")}` : ""}`}
                className={cn("absolute left-0 top-2 h-[calc(100%-0.75rem)] w-[3px] rounded-full", st.cls)} />
            )}
            <p className={cn(/^\s*[-*•]\s/.test(p.text) && "pl-1")}>{renderInline(p.text, byId, onCite)}</p>
          </div>
        );
      })}
    </div>
  );
}

function renderInline(text: string, byId: Map<number, Citation>, onCite: (c: Citation) => void) {
  const parts = text.split(/(\[\d+(?:\s*,\s*\d+)*\]|\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    const m = /^\[(\d+(?:\s*,\s*\d+)*)\]$/.exec(part);
    if (m) {
      return m[1].split(/\s*,\s*/).map((n) => {
        const c = byId.get(Number(n));
        return c ? (
          <button key={`${i}-${n}`} onClick={() => onCite(c)} title={`${c.document_name}${c.page_number ? ` — page ${c.page_number}` : ""}`}
            className="mx-0.5 inline-flex h-[18px] min-w-[18px] -translate-y-px items-center justify-center rounded bg-primary/15 px-1 align-middle font-mono text-[11px] font-semibold text-primary hover:bg-primary/30">
            {n}
          </button>
        ) : (
          <span key={`${i}-${n}`} title="Invalid citation: not in retrieved context" className="mx-0.5 rounded bg-red-500/20 px-1 font-mono text-[11px] text-red-300 line-through">{n}</span>
        );
      });
    }
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    return <span key={i}>{part.replace(/^#{1,6}\s+/, "")}</span>;
  });
}

export function SourceList({ citations, onCite }: { citations: Citation[]; onCite: (c: Citation) => void }) {
  if (!citations.length) return null;
  return (
    <div className="mt-4 grid gap-1.5 border-t border-border pt-3">
      {citations.map((c) => (
        <button key={c.id} onClick={() => onCite(c)}
          className={cn("flex items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-muted", !c.cited && "opacity-50")}>
          <span className="font-mono font-semibold text-primary">[{c.id}]</span>
          <span className="truncate text-foreground">{c.document_name}</span>
          <span className="text-muted-foreground">{c.page_number ? `— Page ${c.page_number}` : `— chunk ${c.chunk_index + 1}`}</span>
          {!c.cited && <span className="ml-auto text-[10px] text-muted-foreground">retrieved, not cited</span>}
        </button>
      ))}
    </div>
  );
}
