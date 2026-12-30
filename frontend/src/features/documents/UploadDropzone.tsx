import { useState } from "react";
import { FileUp, X } from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/primitives";
import { cn, fmtBytes, plural } from "@/lib/utils";
import type { UploadLimits } from "@/types/api";

export interface UploadResult { id: number; name: string; status: "waiting" | "uploading" | "uploaded" | "duplicate" | "rejected"; note?: string; progress?: number }

const Meter = ({ label, used, max, text }: { label: string; used: number; max: number; text: string }) => (
  <div className="min-w-0">
    <div className="flex justify-between gap-3 text-meta"><span className="text-muted-foreground">{label}</span><span className="tabular-nums">{text}</span></div>
    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted"><div className={cn("h-full rounded-full", used / max > 0.9 ? "bg-warn" : "bg-brand")} style={{ width: `${Math.min(100, (used / max) * 100)}%` }} /></div>
  </div>
);

export function UploadDropzone({ limits: l, uploading, onFiles, onBrowse }: { limits: UploadLimits | null; uploading: boolean; onFiles: (f: FileList) => void; onBrowse: () => void }) {
  const [drag, setDrag] = useState(false);
  return (
    <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false); }}
      onDrop={(e) => { e.preventDefault(); setDrag(false); onFiles(e.dataTransfer.files); }}
      className={cn("grid gap-6 rounded-xl border border-dashed p-5 transition-colors sm:p-6 md:grid-cols-[1fr_16rem] md:items-center", drag ? "border-brand bg-brand/10" : "border-border-strong bg-card")}>
      <div className="flex items-center gap-4">
        <span className={cn("grid size-12 shrink-0 place-items-center rounded-lg bg-brand/15 text-primary transition-transform", drag && "-translate-y-1")}><FileUp className="size-6" /></span>
        <div className="min-w-0">
          <p className="text-section">{uploading ? "Uploading your files" : drag ? "Drop to upload" : <>Drop files here, or <button type="button" onClick={onBrowse} className="text-primary underline underline-offset-4 hover:no-underline">choose from your device</button></>}</p>
          <p className="mt-1 text-sm text-muted-foreground">{uploading ? "You can add more when this finishes." : l ? `${l.allowed_types.map((x) => x.toUpperCase()).join(", ")} up to ${l.max_upload_mb} MB each` : " "}</p>
        </div>
      </div>
      {l && l.max_documents != null && (
        <div className="space-y-3">
          <Meter label="Documents" used={l.documents_used} max={l.max_documents} text={`${l.documents_used} of ${l.max_documents}`} />
          {l.max_bytes != null && <Meter label="Storage" used={l.bytes_used} max={l.max_bytes} text={`${fmtBytes(l.bytes_used)} of ${fmtBytes(l.max_bytes)}`} />}
        </div>
      )}
    </div>
  );
}

export function UploadResults({ results, uploading, onClear }: { results: UploadResult[]; uploading: boolean; onClear: () => void }) {
  if (!results.length) return null;
  const done = results.filter((r) => r.status !== "waiting" && r.status !== "uploading").length;
  return (
    <section className="animate-rise rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between gap-3 px-5 py-3"><h2 className="text-section">{uploading ? `Uploading ${plural(results.length, "file")}, ${done} done` : "Upload results"}</h2>
        {!uploading && <Button size="icon" variant="ghost" aria-label="Clear upload results" onClick={onClear}><X /></Button>}</div>
      <ul aria-label="Upload results" aria-live="polite" className="divide-y divide-border border-t border-border">
        {results.map((r) => (
          <li key={r.id} className="px-5 py-2.5 text-sm">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="min-w-0 truncate font-medium">{r.name}</span><StatusBadge status={r.status} />{r.note && <span className="text-meta text-muted-foreground">{r.note}</span>}</div>
            {r.status === "uploading" && <div role="progressbar" aria-label={`Uploading ${r.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((r.progress ?? 0) * 100)} className="mt-2 h-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${(r.progress ?? 0) * 100}%` }} /></div>}
          </li>
        ))}
      </ul>
    </section>
  );
}
