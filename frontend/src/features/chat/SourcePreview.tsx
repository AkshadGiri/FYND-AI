import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button, ErrorNote } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { SkeletonRows } from "@/components/ui/skeleton";
import { api } from "@/services/api";
import type { Citation, DocumentDetail } from "@/types/api";
import { where } from "@/features/chat/AnswerView";
import { Markdown } from "@/features/chat/Markdown";
import { cn, plural } from "@/lib/utils";

/** Markdown files are rendered; text from other formats is shown exactly as extracted. */
function SourceText({ name, text }: { name: string; text: string }) {
  return /\.(md|markdown)$/i.test(name) ? <Markdown text={text} /> : <div className="whitespace-pre-wrap break-words">{text}</div>;
}

/** The passage as it was given to the generator, then its neighbours in the document. */
function SourceDetail({ citation }: { citation: Citation }) {
  const [doc, setDoc] = useState<DocumentDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let stale = false;
    setDoc(null); setErr(null);
    api.document(citation.document_id).then((d) => { if (!stale) setDoc(d); }, (e) => { if (!stale) setErr((e as Error).message); });
    return () => { stale = true; };
  }, [citation.document_id]);
  const i = doc?.chunks.findIndex((c) => c.id === citation.chunk_id) ?? -1;
  const near = doc && i >= 0 ? doc.chunks.slice(Math.max(0, i - 1), i + 2).filter((c) => c.id !== citation.chunk_id) : [];
  return (
    <div className="space-y-6">
      <section>
        <h3 className="mb-3 text-sm font-medium">Passage used as evidence</h3>
        <blockquote className="bracketed px-5 py-3 text-sm leading-relaxed"><SourceText name={citation.document_name} text={citation.content} /></blockquote>
        {citation.rerank_score != null && <p className="mt-3 text-meta text-muted-foreground">Relevance score from the reranker: <span className="tabular-nums text-foreground">{citation.rerank_score.toFixed(3)}</span>. Higher is better; it can be negative.</p>}
      </section>
      <section>
        <h3 className="mb-3 text-sm font-medium">Document context</h3>
        {err ? <ErrorNote>Couldn't load the document: {err}. It may have been deleted.</ErrorNote>
          : !doc ? <SkeletonRows label="Loading the document" rows={2} className="h-16" />
          : i < 0 ? <p className="text-sm text-muted-foreground">The document was indexed again after this answer, so its passages have changed.</p>
          : doc.chunks.length === 1 ? <p className="text-sm text-muted-foreground">This passage is the whole document.</p>
          : <div className="space-y-3">
              <p className="text-meta text-muted-foreground">Passage {i + 1} of {plural(doc.chunks.length, "passage")}. These come just before and after it.</p>
              {near.map((ch) => (
                <div key={ch.id} className="rounded-lg border border-border p-4 text-sm leading-relaxed text-muted-foreground">
                  <div className="mb-1.5 text-meta">{ch.chunk_index < doc.chunks[i].chunk_index ? "Before" : "After"}, {where(ch)}</div>
                  <SourceText name={doc.filename} text={ch.content} />
                </div>
              ))}
            </div>}
      </section>
    </div>
  );
}

/** A drawer over the page: small screens and the admin pages. */
export const SourcePreview = ({ citation, onClose }: { citation: Citation | null; onClose: () => void }) => (
  <Sheet open={!!citation} onOpenChange={(o) => !o && onClose()} title={<>[{citation?.id}] {citation?.document_name}</>} subtitle={citation && `Evidence from ${where(citation)}`}>
    {citation && <SourceDetail citation={citation} />}
  </Sheet>
);

/** The same evidence beside the conversation, so that claim and source can be read together. */
export function EvidencePanel({ citation, siblings, onCite, onClose }: { citation: Citation; siblings: Citation[]; onCite: (c: Citation) => void; onClose: () => void }) {
  const panel = useRef<HTMLElement>(null);
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    opener.current = document.activeElement;
    panel.current?.focus();
    return () => { if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus(); };
  }, []);
  return (
    <aside ref={panel} tabIndex={-1} aria-label="Evidence" onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}
      className="flex w-[26rem] shrink-0 animate-fade-in flex-col border-l border-border bg-sidebar focus:!outline-none">
      <div className="border-b border-border px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0"><h2 className="truncate text-section" title={citation.document_name}>{citation.document_name}</h2><p className="text-meta text-muted-foreground">Evidence from {where(citation)}</p></div>
          <Button size="icon" variant="ghost" aria-label="Close evidence" onClick={onClose}><X /></Button>
        </div>
        {siblings.length > 1 && (
          <div role="group" aria-label="Passages retrieved for this answer" className="mt-3 flex flex-wrap gap-1.5">
            {siblings.map((c) => <button key={c.id} onClick={() => onCite(c)} aria-pressed={c.id === citation.id} aria-label={`Passage ${c.id}, ${c.document_name}${c.cited ? "" : ", not cited"}`}
              className={cn("cite-chip h-7 min-w-8 hover:bg-brand/30", !c.cited && "bg-muted text-muted-foreground", c.id === citation.id && "bg-action-from text-white hover:bg-action-from")}>[{c.id}]</button>)}
          </div>
        )}
      </div>
      <div className="scrollbar-thin flex-1 overflow-y-auto p-5"><SourceDetail key={citation.chunk_id} citation={citation} /></div>
    </aside>
  );
}
