import { useRef, useState } from "react";
import { Eye, FileText, Loader2, RefreshCw, Trash2, Upload, X } from "lucide-react";
import { api, ApiError } from "@/services/api";
import { useAsync } from "@/hooks/useAsync";
import { PageHeader } from "@/components/Layout";
import { Button, Card, Empty } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/StatusBadge";
import { Sheet } from "@/components/ui/sheet";
import { SkeletonRows } from "@/components/ui/skeleton";
import { fmtBytes } from "@/lib/utils";
import type { DocumentDetail, Page, DocumentOut } from "@/types/api";

interface UploadResult { id: number; name: string; status: "waiting" | "uploading" | "uploaded" | "duplicate" | "rejected"; note?: string }
type RowAction = "view" | "reindex" | "delete";
const FAILED: Record<RowAction, string> = { view: "Couldn't open", reindex: "Couldn't reindex", delete: "Couldn't delete" };

const ingesting = (d: DocumentOut) => d.ingestion_status === "pending" || d.ingestion_status === "processing";
const busy = (p: Page<DocumentOut>) => p.items.some(ingesting);

export default function Documents() {
  const { data, reload, error } = useAsync(() => api.documents(), [], busy, 1500);
  const limits = useAsync(() => api.limits(), []);
  const [results, setResults] = useState<UploadResult[]>([]);
  const [uploading, setUploading] = useState(false);
  const [acting, setActing] = useState<Record<string, RowAction | undefined>>({});
  const [rowError, setRowError] = useState<Record<string, string | undefined>>({});
  const [detail, setDetail] = useState<DocumentDetail | null>(null);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const l = limits.data;

  async function uploadFiles(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (!files.length || uploading) return;
    setUploading(true);
    setResults(files.map((f, id) => ({ id, name: f.name, status: "waiting" })));
    const set = (id: number, status: UploadResult["status"], note?: string) => setResults((rs) => rs.map((r) => (r.id === id ? { ...r, status, note } : r)));
    for (const [id, f] of files.entries()) {
      if (l && f.size > l.max_upload_mb * 1024 * 1024) { // no point in sending what the server will refuse
        set(id, "rejected", `The file is ${fmtBytes(f.size)}; the limit is ${l.max_upload_mb} MB.`);
        continue;
      }
      set(id, "uploading");
      try { await api.upload(f); set(id, "uploaded"); }
      catch (e) { set(id, e instanceof ApiError && e.status === 409 ? "duplicate" : "rejected", (e as Error).message.replace(/^Duplicate document: i/, "I")); }
    }
    setUploading(false);
    reload(); limits.reload();
  }

  async function act(d: DocumentOut, action: RowAction, run: () => Promise<void>) {
    setActing((a) => ({ ...a, [d.id]: action })); setRowError((e) => ({ ...e, [d.id]: undefined }));
    try { await run(); }
    catch (e) { setRowError((x) => ({ ...x, [d.id]: `${FAILED[action]} ${d.filename}: ${(e as Error).message}` })); }
    finally { setActing((a) => ({ ...a, [d.id]: undefined })); }
  }
  const view = (d: DocumentOut) => act(d, "view", async () => setDetail(await api.document(d.id)));
  const reindex = (d: DocumentOut) => act(d, "reindex", async () => { await api.reindex(d.id); await reload(); });
  const remove = (d: DocumentOut) => {
    if (!confirm(`Delete ${d.filename}? Its text is removed from every index and can't be recovered.`)) return;
    act(d, "delete", async () => { await api.deleteDocument(d.id); await reload(); limits.reload(); });
  };

  const actionButton = (d: DocumentOut, action: RowAction, label: string, icon: React.ReactNode, run: (d: DocumentOut) => void) => (
    <Button size="icon" variant="ghost" title={label} aria-label={`${label} ${d.filename}`} onClick={() => run(d)}
      disabled={!!acting[d.id] || (action === "reindex" && ingesting(d))}>{acting[d.id] === action ? <Loader2 className="animate-spin" /> : icon}</Button>
  );

  return (
    <div>
      <PageHeader title="Documents" description="PDF, DOCX, TXT and Markdown. Parsed, chunked, embedded into Qdrant and indexed in BM25."
        actions={<Button disabled={uploading} onClick={() => input.current?.click()}>{uploading ? <><Loader2 className="animate-spin" />Uploading…</> : <><Upload />Upload</>}</Button>} />
      <div className="space-y-4 p-6">
        <input ref={input} type="file" multiple hidden accept={l ? [...l.allowed_types.map((x) => `.${x}`), ".markdown"].join(",") : undefined} onChange={(e) => { uploadFiles(e.target.files); e.target.value = ""; }} />
        <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); uploadFiles(e.dataTransfer.files); }}
          className={`rounded-lg border border-dashed p-6 text-center text-sm transition-colors ${drag ? "border-primary bg-primary/5" : "border-border text-muted-foreground"}`}>
          <p>{uploading ? "Uploading. You can drop more files when this finishes." : "Drop files here"}</p>
          {l && <p className="mt-1 text-xs">{l.allowed_types.map((x) => x.toUpperCase()).join(", ")} · up to {l.max_upload_mb} MB per file</p>}
          {l && l.max_documents != null && <p className="mt-1 text-xs">{l.documents_used} of {l.max_documents} documents{l.max_bytes != null && ` · ${fmtBytes(l.bytes_used)} of ${fmtBytes(l.max_bytes)}`} used</p>}
        </div>
        {results.length > 0 && (
          <Card className="flex items-start gap-2 p-3">
            <ul aria-label="Upload results" aria-live="polite" className="min-w-0 flex-1 space-y-1.5">
              {results.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
                  <span className="min-w-0 truncate font-medium">{r.name}</span><StatusBadge status={r.status} />
                  {r.note && <span className="text-xs text-muted-foreground">{r.note}</span>}
                </li>
              ))}
            </ul>
            {!uploading && <Button size="icon" variant="ghost" aria-label="Clear upload results" onClick={() => setResults([])}><X /></Button>}
          </Card>
        )}
        {error && <p role="alert" className="text-sm text-red-300">Couldn't load your documents: {error}</p>}
        <Card className="relative scrollbar-thin overflow-x-auto">
          {!data ? (error ? <Empty title="Documents unavailable" /> : <div className="p-4"><SkeletonRows label="Loading documents" className="h-12" /></div>) : data.items.length === 0 ? (
            <Empty icon={<FileText className="size-6" />} title="No documents yet">Upload a file to start asking questions about it.</Empty>
          ) : (
            <table className="block w-full text-sm md:table">
              <thead className="hidden text-left md:table-header-group text-xs text-muted-foreground">
                <tr className="border-b border-border"><th className="px-4 py-2.5 font-medium">Name</th><th className="px-4 font-medium">Status</th><th className="px-4 font-medium">Chunks</th><th className="px-4 font-medium">Pages</th><th className="px-4 font-medium">Size</th><th className="px-4 font-medium">Uploaded</th><th><span className="sr-only">Actions</span></th></tr>
              </thead>
              <tbody className="block md:table-row-group">
                {data?.items.map((d) => (
                  <tr key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 p-3 md:table-row md:p-0 border-b border-border/60 last:border-0">
                    <td className="w-full min-w-0 md:w-auto md:px-4 md:py-2.5"><div className="break-words font-medium">{d.filename}</div><div className="font-mono text-[11px] text-muted-foreground">{d.file_type.toUpperCase()} · {d.file_hash.slice(0, 12)}</div>
                      <div className="text-xs text-muted-foreground md:hidden">{d.total_chunks} {d.total_chunks === 1 ? "chunk" : "chunks"} · {fmtBytes(d.file_size)} · {new Date(d.created_at).toLocaleDateString()}</div>
                      {d.ingestion_error && <div className="mt-1 text-xs text-red-300">{d.ingestion_error}</div>}
                      {rowError[d.id] && <div role="alert" className="mt-1 text-xs text-red-300">{rowError[d.id]}</div>}</td>
                    <td className="md:px-4"><StatusBadge status={d.ingestion_status} /></td>
                    <td className="hidden px-4 font-mono md:table-cell">{d.total_chunks}</td>
                    <td className="hidden px-4 font-mono md:table-cell">{d.total_pages ?? "—"}</td>
                    <td className="hidden px-4 font-mono text-xs md:table-cell">{fmtBytes(d.file_size)}</td>
                    <td className="hidden px-4 text-xs text-muted-foreground md:table-cell">{new Date(d.created_at).toLocaleString()}</td>
                    <td className="ml-auto md:px-4">
                      <div className="flex justify-end gap-1">
                        {actionButton(d, "view", "View", <Eye />, view)}
                        {actionButton(d, "reindex", "Reindex", <RefreshCw />, reindex)}
                        {actionButton(d, "delete", "Delete", <Trash2 />, remove)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
      <Sheet open={!!detail} onOpenChange={(o) => !o && setDetail(null)} title={detail?.filename} subtitle={detail && `${detail.total_chunks} ${detail.total_chunks === 1 ? "chunk" : "chunks"} · ${detail.file_type.toUpperCase()}`}>
        {detail && (
          <div className="space-y-3">
            <pre className="overflow-x-auto rounded-md border border-border bg-background p-3 font-mono text-[11px] text-muted-foreground">{JSON.stringify(detail.metadata, null, 2)}</pre>
            {detail.chunks.map((c) => (
              <div key={c.id} className="rounded-md border border-border p-3 text-xs leading-relaxed">
                <div className="mb-1 font-mono text-[11px] text-muted-foreground">chunk {c.chunk_index + 1}{c.page_number ? ` · page ${c.page_number}` : ""} · {c.token_count} tokens{c.metadata.section ? ` · ${c.metadata.section}` : ""}</div>
                <p className="whitespace-pre-wrap">{c.content}</p>
              </div>
            ))}
          </div>
        )}
      </Sheet>
    </div>
  );
}
