import { useEffect, useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { api } from "@/services/api";
import type { Citation, DocumentDetail } from "@/types/api";
import { Markdown } from "@/features/chat/Markdown";
import { cn } from "@/lib/utils";

/** Markdown files are rendered; text from other formats is shown exactly as extracted. */
function SourceText({ name, text }: { name: string; text: string }) {
  return /\.(md|markdown)$/i.test(name) ? <Markdown text={text} /> : <div className="whitespace-pre-wrap">{text}</div>;
}

/** Opens the cited document, scrolled to the exact chunk; neighbouring chunks give context. */
export function SourcePreview({ citation, onClose }: { citation: Citation | null; onClose: () => void }) {
  const [doc, setDoc] = useState<DocumentDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setDoc(null); setErr(null);
    if (citation) api.document(citation.document_id).then(setDoc).catch((e) => setErr(e.message));
  }, [citation]);
  useEffect(() => {
    if (doc && citation) setTimeout(() => document.getElementById(`chunk-${citation.chunk_id}`)?.scrollIntoView({ block: "center" }), 50);
  }, [doc, citation]);
  return (
    <Sheet open={!!citation} onOpenChange={(o) => !o && onClose()}
      title={<>[{citation?.id}] {citation?.document_name}</>}
      subtitle={citation && (citation.page_number ? `Page ${citation.page_number} · chunk ${citation.chunk_index + 1}` : `Chunk ${citation.chunk_index + 1}`)}>
      {citation && (
        <div className="mb-4 rounded-md border border-primary/40 bg-primary/5 p-3 text-sm leading-relaxed">
          <SourceText name={citation.document_name} text={citation.content} />
          {citation.rerank_score != null && <div className="mt-2 font-mono text-[11px] text-muted-foreground">cross-encoder score {citation.rerank_score.toFixed(3)}</div>}
        </div>
      )}
      {err && <p className="text-sm text-red-300">Could not load document: {err} (it may have been deleted).</p>}
      {doc && (
        <div className="space-y-2">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Document context</p>
          {doc.chunks.map((ch) => (
            <div key={ch.id} id={`chunk-${ch.id}`}
              className={cn("rounded-md border p-3 text-xs leading-relaxed", ch.id === citation?.chunk_id ? "border-primary/60 bg-primary/10 text-foreground" : "border-border text-muted-foreground")}>
              <div className="mb-1 font-mono text-[10px] text-muted-foreground">chunk {ch.chunk_index + 1}{ch.page_number ? ` · page ${ch.page_number}` : ""} · {ch.token_count} tokens</div>
              <SourceText name={doc.filename} text={ch.content} />
            </div>
          ))}
        </div>
      )}
    </Sheet>
  );
}
