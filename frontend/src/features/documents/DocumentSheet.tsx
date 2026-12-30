import { Link } from "react-router-dom";
import { MessagesSquare } from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";
import { Button, Empty } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { fmtBytes, fmtDate, plural } from "@/lib/utils";
import type { DocumentDetail } from "@/types/api";

const words = (key: string) => key.replace(/_/g, " ");
/** Metadata values are strings, numbers, lists or flat objects such as {"chunk_size": 800}. */
const show = (v: unknown): string => Array.isArray(v) ? v.map(show).join(", ")
  : v && typeof v === "object" ? Object.entries(v).map(([k, x]) => `${words(k)} ${show(x)}`).join(", ") : String(v);

/** Everything known about one document, and the passages that search sees. */
export function DocumentSheet({ doc, onClose }: { doc: DocumentDetail | null; onClose: () => void }) {
  const facts: [string, React.ReactNode][] = doc ? [
    ["Status", <StatusBadge key="s" job status={doc.ingestion_status} />], ["Type", doc.file_type.toUpperCase()], ["Size", fmtBytes(doc.file_size)],
    ...(doc.total_pages != null ? [["Pages", doc.total_pages] as [string, React.ReactNode]] : []), ["Added", fmtDate(doc.created_at)],
    ["Fingerprint", <span key="h" title={doc.file_hash} className="font-mono text-xs">{doc.file_hash.slice(0, 12)}</span>],
    ...Object.entries(doc.metadata).filter(([, v]) => v !== null && v !== "").map(([k, v]) => [k[0].toUpperCase() + words(k.slice(1)), show(v)] as [string, React.ReactNode]),
  ] : [];
  return (
    <Sheet open={!!doc} onOpenChange={(o) => !o && onClose()} title={doc?.filename} subtitle={doc && plural(doc.total_chunks, "searchable passage")}>
      {doc && (
        <div className="space-y-6">
          {doc.ingestion_status === "indexed" && <Button asChild><Link to="/chat" state={{ scope: [{ id: doc.id, filename: doc.filename }] }}><MessagesSquare />Ask about this document</Link></Button>}
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">{facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>)}</dl>
          <section>
            <h3 className="text-section">Passages</h3>
            {!doc.chunks.length && <Empty title="Nothing indexed yet">{doc.ingestion_error}</Empty>}
            <ol className="mt-3 space-y-3">
              {doc.chunks.map((c) => (
                <li key={c.id} className="rounded-lg border border-border bg-card p-4">
                  <div className="mb-2 text-meta text-muted-foreground">Chunk {c.chunk_index + 1}{c.page_number ? `, page ${c.page_number}` : ""}, {plural(c.token_count, "token")}{c.metadata.section ? `, ${c.metadata.section}` : ""}</div>
                  <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{c.content}</p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
    </Sheet>
  );
}
