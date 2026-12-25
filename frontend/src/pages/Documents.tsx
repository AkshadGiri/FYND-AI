import { useRef, useState } from "react";
import { FileText, RefreshCw, Trash2, Upload, Eye } from "lucide-react";
import { api } from "@/services/api";
import { useAsync } from "@/hooks/useAsync";
import { PageHeader } from "@/components/Layout";
import { Button, Card, Empty } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/StatusBadge";
import { Sheet } from "@/components/ui/sheet";
import { fmtBytes } from "@/lib/utils";
import type { DocumentDetail, Page, DocumentOut } from "@/types/api";

const busy = (p: Page<DocumentOut>) => p.items.some((d) => d.ingestion_status === "pending" || d.ingestion_status === "processing");

export default function Documents() {
  const { data, reload, error } = useAsync(() => api.documents(), [], busy, 1500);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [detail, setDetail] = useState<DocumentDetail | null>(null);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function uploadFiles(files: FileList | null) {
    if (!files) return;
    for (const f of Array.from(files)) {
      try { await api.upload(f); setMsg({ tone: "ok", text: `${f.name}: queued for ingestion` }); }
      catch (e) { setMsg({ tone: "err", text: `${f.name}: ${(e as Error).message}` }); }
    }
    reload();
  }

  return (
    <div>
      <PageHeader title="Documents" description="PDF, DOCX, TXT and Markdown. Parsed, chunked, embedded into Qdrant and indexed in BM25."
        actions={<Button onClick={() => input.current?.click()}><Upload />Upload</Button>} />
      <div className="space-y-4 p-6">
        <input ref={input} type="file" multiple hidden accept=".pdf,.docx,.txt,.md,.markdown" onChange={(e) => { uploadFiles(e.target.files); e.target.value = ""; }} />
        <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); uploadFiles(e.dataTransfer.files); }}
          className={`rounded-lg border border-dashed p-6 text-center text-sm transition-colors ${drag ? "border-primary bg-primary/5" : "border-border text-muted-foreground"}`}>
          Drop files here · max size enforced server-side · duplicates detected by SHA-256
        </div>
        {msg && <p className={`text-sm ${msg.tone === "ok" ? "text-emerald-300" : "text-red-300"}`}>{msg.text}</p>}
        {error && <p className="text-sm text-red-300">{error}</p>}
        <Card className="overflow-x-auto">
          {data && data.items.length === 0 ? (
            <Empty icon={<FileText className="size-6" />} title="No documents yet">Upload files, or run <code className="font-mono text-xs">python -m app.cli seed</code> to load the sample corpus.</Empty>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b border-border"><th className="px-4 py-2.5 font-medium">Name</th><th className="px-4 font-medium">Status</th><th className="px-4 font-medium">Chunks</th><th className="px-4 font-medium">Pages</th><th className="px-4 font-medium">Size</th><th className="px-4 font-medium">Uploaded</th><th /></tr>
              </thead>
              <tbody>
                {data?.items.map((d) => (
                  <tr key={d.id} className="border-b border-border/60 last:border-0">
                    <td className="px-4 py-2.5"><div className="font-medium">{d.filename}</div><div className="font-mono text-[10px] text-muted-foreground">{d.file_type.toUpperCase()} · {d.file_hash.slice(0, 12)}</div>
                      {d.ingestion_error && <div className="mt-1 text-xs text-red-300">{d.ingestion_error}</div>}</td>
                    <td className="px-4"><StatusBadge status={d.ingestion_status} /></td>
                    <td className="px-4 font-mono">{d.total_chunks}</td>
                    <td className="px-4 font-mono">{d.total_pages ?? "—"}</td>
                    <td className="px-4 font-mono text-xs">{fmtBytes(d.file_size)}</td>
                    <td className="px-4 text-xs text-muted-foreground">{new Date(d.created_at).toLocaleString()}</td>
                    <td className="px-4">
                      <div className="flex justify-end gap-1">
                        <Button size="icon" variant="ghost" title="Inspect" onClick={async () => setDetail(await api.document(d.id))}><Eye /></Button>
                        <Button size="icon" variant="ghost" title="Reindex" onClick={async () => { await api.reindex(d.id); reload(); }}><RefreshCw /></Button>
                        <Button size="icon" variant="ghost" title="Delete" onClick={async () => { if (confirm(`Delete ${d.filename} from all indexes?`)) { await api.deleteDocument(d.id); reload(); } }}><Trash2 /></Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
      <Sheet open={!!detail} onOpenChange={(o) => !o && setDetail(null)} title={detail?.filename} subtitle={detail && `${detail.total_chunks} chunks · ${detail.file_type.toUpperCase()}`}>
        {detail && (
          <div className="space-y-3">
            <pre className="overflow-x-auto rounded-md border border-border bg-background p-3 font-mono text-[11px] text-muted-foreground">{JSON.stringify(detail.metadata, null, 2)}</pre>
            {detail.chunks.map((c) => (
              <div key={c.id} className="rounded-md border border-border p-3 text-xs leading-relaxed">
                <div className="mb-1 font-mono text-[10px] text-muted-foreground">chunk {c.chunk_index + 1}{c.page_number ? ` · page ${c.page_number}` : ""} · {c.token_count} tokens{c.metadata.section ? ` · ${c.metadata.section}` : ""}</div>
                <p className="whitespace-pre-wrap">{c.content}</p>
              </div>
            ))}
          </div>
        )}
      </Sheet>
    </div>
  );
}
