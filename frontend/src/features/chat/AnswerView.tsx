import { useMemo } from "react";
import { FileText } from "lucide-react";
import type { Citation, Validation } from "@/types/api";
import { PARA_STATUS } from "@/components/StatusBadge";
import { Markdown } from "@/features/chat/Markdown";
import { answerUnits } from "@/features/chat/paragraphs";
import { cn, plural } from "@/lib/utils";

export const where = (c: { page_number: number | null; chunk_index: number }) => (c.page_number ? `page ${c.page_number}` : `chunk ${c.chunk_index + 1}`);

/** Renders an answer paragraph by paragraph, with clickable [n] citations and a validation marker on each. */
export function AnswerView({ text, citations, validation, onCite, className }: {
  text: string; citations: Citation[]; validation?: Validation | null; onCite: (c: Citation) => void; className?: string;
}) {
  const cites = useMemo(() => new Map(citations.map((c) => [c.id, c])), [citations]);
  const units = useMemo(() => answerUnits(text, validation?.paragraphs), [text, validation]);
  const legend = [...new Set(units.map((u) => u.v?.status).filter((s): s is string => !!s && s !== "non_factual" && s in PARA_STATUS))];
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
      {legend.length > 0 && (
        <p className="mt-4 flex flex-wrap gap-x-4 gap-y-1 pl-4 text-meta text-muted-foreground">
          {legend.map((s) => <span key={s} className="flex items-center gap-2"><span className={cn("h-3 w-[3px] rounded-full", PARA_STATUS[s].cls)} />{PARA_STATUS[s].label}</span>)}
        </p>
      )}
    </div>
  );
}

function Source({ c, active, onCite }: { c: Citation; active: boolean; onCite: (c: Citation) => void }) {
  return (
    <button onClick={() => onCite(c)} data-source={c.document_name} aria-pressed={active}
      className={cn("group flex min-w-0 gap-3 rounded-lg border p-3 text-left transition-colors", active ? "border-brand bg-brand/10" : "border-border bg-card hover:border-border-strong hover:bg-elevated")}>
      <span className={cn("cite-chip mt-px", !c.cited && "bg-muted text-muted-foreground")}>[{c.id}]</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2"><span className="truncate text-sm font-medium">{c.document_name}</span><span className="shrink-0 text-meta text-muted-foreground">{where(c)}</span></span>
        <span className="mt-0.5 line-clamp-2 break-words text-meta text-muted-foreground">{c.content}</span>
      </span>
    </button>
  );
}

/** The passages behind an answer: the cited ones first, the rest on request. */
export function SourceList({ citations, active, onCite }: { citations: Citation[]; active?: Citation | null; onCite: (c: Citation) => void }) {
  if (!citations.length) return null;
  const cited = citations.filter((c) => c.cited);
  const rest = citations.filter((c) => !c.cited);
  const grid = (items: Citation[]) => <div className="grid gap-2 sm:grid-cols-2">{items.map((c) => <Source key={c.id} c={c} active={active?.chunk_id === c.chunk_id} onCite={onCite} />)}</div>;
  return (
    <section aria-label="Evidence" className="mt-5 space-y-3">
      {cited.length > 0 && <><h3 className="flex items-center gap-2 text-sm font-medium"><FileText className="size-4 text-primary" />Evidence cited</h3>{grid(cited)}</>}
      {rest.length > 0 && (
        <details className="text-sm" open={!cited.length}><summary className="w-fit cursor-pointer rounded text-meta text-muted-foreground hover:text-foreground">{plural(rest.length, "passage")} retrieved but not cited</summary><div className="mt-3">{grid(rest)}</div></details>
      )}
    </section>
  );
}
