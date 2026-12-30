import { AlertTriangle, Copy, Layers, RotateCw } from "lucide-react";
import { Mark } from "@/components/Brand";
import { StatusBadge } from "@/components/StatusBadge";
import { Badge, Button, ErrorNote } from "@/components/ui/primitives";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { AnswerView, SourceList, where } from "@/features/chat/AnswerView";
import { fmtMs } from "@/lib/utils";
import type { Citation, RetrievalTrace, Validation } from "@/types/api";

export interface Turn {
  id: string;
  question: string; answer: string; status: string; citations: Citation[]; validation: Validation | null;
  warning: string | null; trace: RetrievalTrace | null; timings: Record<string, number>; mode?: string; error?: string;
}
export const running = (t: Turn) => t.status === "streaming" || t.status === "validating";

/** The answer with its sources written out, so that [1] still means something after pasting. */
async function copy(t: Turn) {
  const cited = t.citations.filter((c) => c.cited).map((c) => `[${c.id}] ${c.document_name}, ${where(c)}`);
  try { await navigator.clipboard.writeText(cited.length ? `${t.answer}\n\nSources\n${cited.join("\n")}` : t.answer); toast("Answer copied with its sources"); }
  catch { toast("Your browser blocked copying. Select the text instead."); }
}

export function ChatMessage({ turn: t, active, busy, onCite, onInspect, onRetry }: {
  turn: Turn; active: Citation | null; busy: boolean; onCite: (c: Citation) => void; onInspect: () => void; onRetry: () => void;
}) {
  const live = running(t);
  const finished = !live && t.status !== "error";
  return (
    <article className="animate-rise space-y-5">
      <div className="flex justify-end"><div className="max-w-[85%] whitespace-pre-wrap break-words rounded-xl rounded-br-sm bg-muted px-4 py-2.5 text-[15px]">{t.question}</div></div>
      <div className="flex gap-4">
        <Mark className="mt-0.5 hidden size-7 sm:block" />
        <div className="min-w-0 flex-1">
          <div className="mb-3 flex min-h-7 flex-wrap items-center gap-2">
            {t.status === "streaming" ? <Badge tone="primary">{t.answer ? "Writing" : "Finding evidence"}</Badge> : t.status !== "error" && <StatusBadge status={t.status} />}
            {t.mode === "extractive" && <Badge title="No language model is configured, so the answer consists of sentences from your documents">Quoted word for word</Badge>}
            {t.validation && t.status !== "insufficient_evidence" && t.status !== "verified" && <Badge>{(t.validation.supported_ratio * 100).toFixed(0)}% of claims supported</Badge>}
          </div>
          {t.error ? <ErrorNote>{t.error}</ErrorNote>
            : live && !t.answer ? <div className="space-y-2.5" role="status"><span className="sr-only">Retrieving evidence</span><Skeleton className="h-4 w-11/12" /><Skeleton className="h-4 w-4/5" /><Skeleton className="h-4 w-2/3" /></div>
            : t.status === "stopped" && !t.answer ? <p className="text-sm text-muted-foreground">Stopped before an answer was written.</p>
            : <AnswerView text={t.answer} citations={t.citations} validation={finished && t.status !== "stopped" ? t.validation : null} onCite={onCite} className={live || t.status === "stopped" ? "text-muted-foreground" : undefined} />}
          {t.status === "stopped" && t.answer && <p className="mt-3 flex gap-2 text-sm text-warn"><AlertTriangle className="size-4 shrink-0 translate-y-0.5" />Partial answer. Its citations were not validated.</p>}
          {t.warning && <div className="mt-4 flex gap-2.5 rounded-lg border border-warn/30 bg-warn/5 p-3 text-sm text-warn"><AlertTriangle className="size-4 shrink-0 translate-y-0.5" />{t.warning}</div>}
          {t.status !== "streaming" && <SourceList citations={t.citations} active={active} onCite={onCite} />}
          {!live && (
            <div className="mt-4 flex flex-wrap items-center gap-1">
              {(t.status === "stopped" || t.status === "error") && <Button variant="outline" size="sm" className="mr-1" disabled={busy} onClick={onRetry}><RotateCw />Retry</Button>}
              {t.answer && <Button variant="ghost" size="sm" className="-ml-2 px-2" onClick={() => copy(t)}><Copy />Copy answer</Button>}
              {t.trace && <Button variant="ghost" size="sm" className="px-2" aria-label="Inspect" onClick={onInspect}><Layers />Inspect retrieval</Button>}
              {finished && t.timings.retrieval_total != null && <span className="ml-auto text-meta tabular-nums text-muted-foreground">Found in {fmtMs(t.timings.retrieval_total)}{t.timings.llm_generation != null && `, written in ${fmtMs(t.timings.llm_generation)}`}</span>}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
