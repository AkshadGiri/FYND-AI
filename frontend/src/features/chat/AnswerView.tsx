import { useMemo } from "react";
import type { Citation, Validation } from "@/types/api";
import { PARA_STATUS } from "@/components/StatusBadge";
import { Markdown } from "@/features/chat/Markdown";
import { answerUnits } from "@/features/chat/paragraphs";
import { cn } from "@/lib/utils";

/** Renders an answer paragraph by paragraph, with clickable [n] citations and a validation marker on each. */
export function AnswerView({ text, citations, validation, onCite, className }: {
  text: string; citations: Citation[]; validation?: Validation | null; onCite: (c: Citation) => void; className?: string;
}) {
  const cites = useMemo(() => new Map(citations.map((c) => [c.id, c])), [citations]);
  const units = useMemo(() => answerUnits(text, validation?.paragraphs), [text, validation]);
  return (
    <div className={cn("text-[15px] leading-relaxed", className)}>
      {units.map((u, i) => {
        const st = u.v && PARA_STATUS[u.v.status];
        return (
          <div key={i} className={cn("relative pl-4", i > 0 && (u.item ? "mt-1" : "mt-3"))}>
            {st && (
              <span title={`${st.label}${u.v?.support_score != null ? ` · support ${u.v.support_score.toFixed(2)}` : ""}${u.v?.issues.length ? ` · ${u.v.issues.join("; ")}` : ""}`}
                className={cn("absolute bottom-0.5 left-0 top-0.5 w-[3px] rounded-full", st.cls)} />
            )}
            <Markdown text={u.text} cites={cites} onCite={onCite} />
          </div>
        );
      })}
    </div>
  );
}

export function SourceList({ citations, onCite }: { citations: Citation[]; onCite: (c: Citation) => void }) {
  if (!citations.length) return null;
  return (
    <div className="mt-4 grid gap-1.5 border-t border-border pt-3">
      {citations.map((c) => (
        <button key={c.id} onClick={() => onCite(c)}
          className="flex items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-muted">
          <span className={cn("font-mono font-semibold", c.cited ? "text-primary" : "text-muted-foreground")}>[{c.id}]</span>
          <span className={cn("truncate", c.cited ? "text-foreground" : "text-muted-foreground")}>{c.document_name}</span>
          <span className="shrink-0 text-muted-foreground">{c.page_number ? `— Page ${c.page_number}` : `— chunk ${c.chunk_index + 1}`}</span>
          {!c.cited && <span className="ml-auto shrink-0 text-[11px] text-muted-foreground"><span className="hidden sm:inline">retrieved, </span>not cited</span>}
        </button>
      ))}
    </div>
  );
}
