import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Eye, Library, Loader2, RefreshCw, Search, Trash2, Upload } from "lucide-react";
import { api, ApiError } from "@/services/api";
import { useAsync } from "@/hooks/useAsync";
import { PageBody, PageHeader } from "@/components/Layout";
import { StatusBadge } from "@/components/StatusBadge";
import { confirm } from "@/components/ui/confirm";
import { Button, Card, Empty, ErrorNote, Input, Select } from "@/components/ui/primitives";
import { SkeletonRows } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { DocumentSheet } from "@/features/documents/DocumentSheet";
import { FileIcon } from "@/features/documents/FileIcon";
import { UploadDropzone, UploadResults, type UploadResult } from "@/features/documents/UploadDropzone";
import { fmtBytes, fmtDate, plural } from "@/lib/utils";
import type { DocumentDetail, DocumentOut, Page } from "@/types/api";

type RowAction = "view" | "reindex" | "delete";
const FAILED: Record<RowAction, string> = { view: "Couldn't open", reindex: "Couldn't reindex", delete: "Couldn't delete" };
const STATUS = { indexed: "Indexed", processing: "Processing", pending: "Queued", failed: "Failed" };

const ingesting = (d: DocumentOut) => d.ingestion_status === "pending" || d.ingestion_status === "processing";
const busy = (p: Page<DocumentOut>) => p.items.some(ingesting);

export default function Documents() {
  const { data, reload, error } = useAsync(() => api.documents(200), [], busy, 1500);
  const limits = useAsync(() => api.limits(), []);
  const [params, setParams] = useSearchParams();
  const wanted = params.get("open");
  const [results, setResults] = useState<UploadResult[]>([]);
  const [uploading, setUploading] = useState(false);
  const [acting, setActing] = useState<Record<string, RowAction | undefined>>({});
  const [rowError, setRowError] = useState<Record<string, string | undefined>>({});
  const [detail, setDetail] = useState<DocumentDetail | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [find, setFind] = useState("");
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const l = limits.data;

  // A link from the overview opens one document directly.
  useEffect(() => {
    if (!wanted) return;
    let stale = false;
    setLinkError(null);
    api.document(wanted).then((d) => { if (!stale) setDetail(d); }, (e) => { if (!stale) setLinkError(`Couldn't open that document: ${(e as Error).message}`); });
    return () => { stale = true; };
  }, [wanted]);
  const closeDetail = () => { setDetail(null); if (wanted) setParams({}, { replace: true }); };

  async function uploadFiles(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (!files.length || uploading) return;
    setUploading(true);
    setResults(files.map((f, id) => ({ id, name: f.name, status: "waiting" })));
    const set = (id: number, patch: Partial<UploadResult>) => setResults((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    for (const [id, f] of files.entries()) {
      if (l && f.size > l.max_upload_mb * 1024 * 1024) { // no point in sending what the server will refuse
        set(id, { status: "rejected", note: `The file is ${fmtBytes(f.size)}; the limit is ${l.max_upload_mb} MB.` });
        continue;
      }
      set(id, { status: "uploading" });
      try { await api.upload(f, (progress) => set(id, { progress })); set(id, { status: "uploaded" }); reload(); }
      catch (e) { set(id, { status: e instanceof ApiError && e.status === 409 ? "duplicate" : "rejected", note: (e as Error).message.replace(/^Duplicate document: i/, "I") }); }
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
  const reindex = (d: DocumentOut) => act(d, "reindex", async () => { await api.reindex(d.id); await reload(); toast(`Reindexing ${d.filename}`); });
  const remove = async (d: DocumentOut) => {
    if (!await confirm({ title: `Delete ${d.filename}?`, body: "Its text is removed from every index and can't be recovered. Saved answers keep the passages they quoted.", action: "Delete document" })) return;
    act(d, "delete", async () => { await api.deleteDocument(d.id); await reload(); limits.reload(); toast(`Deleted ${d.filename}`); });
  };

  const actionButton = (d: DocumentOut, action: RowAction, label: string, icon: React.ReactNode, run: (d: DocumentOut) => void) => (
    <Button size="icon" variant="ghost" title={label} aria-label={`${label} ${d.filename}`} onClick={() => run(d)}
      disabled={!!acting[d.id] || (action === "reindex" && ingesting(d))}>{acting[d.id] === action ? <Loader2 className="animate-spin" /> : icon}</Button>
  );

  const all = data?.items ?? [];
  const types = [...new Set(all.map((d) => d.file_type))].sort();
  const shown = all.filter((d) => d.filename.toLowerCase().includes(find.trim().toLowerCase()) && (!status || d.ingestion_status === status) && (!type || d.file_type === type));
  const browse = () => input.current?.click();

  return (
    <div>
      <PageHeader title="Documents" description="Your knowledge library. Files are split into passages and indexed for search by meaning and by exact words."
        actions={<Button disabled={uploading} onClick={browse}>{uploading ? <><Loader2 className="animate-spin" />Uploading…</> : <><Upload />Upload</>}</Button>} />
      <PageBody>
        <input ref={input} type="file" multiple hidden accept={l ? [...l.allowed_types.map((x) => `.${x}`), ".markdown"].join(",") : undefined} onChange={(e) => { uploadFiles(e.target.files); e.target.value = ""; }} />
        <UploadDropzone limits={l} uploading={uploading} onFiles={uploadFiles} onBrowse={browse} />
        <UploadResults results={results} uploading={uploading} onClear={() => setResults([])} />
        {(error || linkError) && <ErrorNote>{error ? `Couldn't load your documents: ${error}` : linkError}</ErrorNote>}
        <Card id="library" className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-border p-3 sm:px-5">
            <h2 className="mr-auto text-section">Library {data && <span className="font-normal text-muted-foreground">{shown.length === all.length ? data.total : `${shown.length} of ${data.total}`}</span>}</h2>
            <div className="relative w-full sm:w-60"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input type="search" className="pl-9" aria-label="Search documents by name" placeholder="Search by name" value={find} onChange={(e) => setFind(e.target.value)} /></div>
            <Select aria-label="Filter by status" className="min-w-0 flex-1 sm:flex-none" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{Object.entries(STATUS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select>
            <Select aria-label="Filter by type" className="min-w-0 flex-1 sm:flex-none" value={type} onChange={(e) => setType(e.target.value)}><option value="">All types</option>{types.map((t) => <option key={t} value={t}>{t.toUpperCase()}</option>)}</Select>
          </div>
          {!data ? (error ? <Empty title="Documents unavailable" /> : <div className="p-4"><SkeletonRows label="Loading documents" className="h-14" /></div>)
            : !all.length ? <Empty icon={<Library className="size-7 text-primary" />} title="No documents yet">Upload a file to start asking questions about it.</Empty>
            : !shown.length ? <Empty title="No documents match">Try another name, or <button className="text-primary underline underline-offset-2" onClick={() => { setFind(""); setStatus(""); setType(""); }}>clear the filters</button>.</Empty>
            : (
              <table className="block w-full text-sm md:table">
                <thead className="hidden text-left text-meta text-muted-foreground md:table-header-group">
                  <tr className="border-b border-border">{["Name", "Status", "Chunks", "Pages", "Size", "Added"].map((h, i) => <th key={h} className={`py-2.5 font-medium ${i ? "px-4" : "pl-5"} ${i > 1 && i < 5 ? "text-right" : ""}`}>{h}</th>)}<th><span className="sr-only">Actions</span></th></tr>
                </thead>
                <tbody className="block divide-y divide-border md:table-row-group">
                  {shown.map((d) => (
                    <tr key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-4 transition-colors hover:bg-elevated md:table-row md:p-0">
                      <td className="w-full min-w-0 md:w-auto md:py-3 md:pl-5">
                        <div className="flex items-center gap-3.5"><FileIcon type={d.file_type} />
                          <div className="min-w-0"><div className="break-words font-medium">{d.filename}</div>
                            <div className="text-meta text-muted-foreground md:hidden">{plural(d.total_chunks, "chunk")}, {fmtBytes(d.file_size)}, {fmtDate(d.created_at)}</div>
                            {d.ingestion_error && <div className="mt-1 text-meta text-bad">{d.ingestion_error}</div>}
                            {rowError[d.id] && <div role="alert" className="mt-1 text-meta text-bad">{rowError[d.id]}</div>}</div></div></td>
                      <td className="md:px-4"><StatusBadge job status={d.ingestion_status} /></td>
                      <td className="hidden px-4 text-right tabular-nums md:table-cell">{d.total_chunks}</td>
                      <td className="hidden px-4 text-right tabular-nums md:table-cell">{d.total_pages ?? <span className="text-muted-foreground" title="Only PDF files have pages">n/a</span>}</td>
                      <td className="hidden whitespace-nowrap px-4 text-right tabular-nums md:table-cell">{fmtBytes(d.file_size)}</td>
                      <td className="hidden whitespace-nowrap px-4 text-muted-foreground md:table-cell" title={new Date(d.created_at).toLocaleString()}>{fmtDate(d.created_at)}</td>
                      <td className="ml-auto md:pr-3">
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
          {data && data.total > all.length && <p className="border-t border-border px-5 py-3 text-meta text-muted-foreground">Showing your newest {all.length} documents. Search and filters cover these.</p>}
        </Card>
      </PageBody>
      <DocumentSheet doc={detail} onClose={closeDetail} />
    </div>
  );
}
