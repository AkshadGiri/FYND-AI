import { useState } from "react";
import { FileText } from "lucide-react";
import { Button, Empty } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { SkeletonRows } from "@/components/ui/skeleton";
import { api } from "@/services/api";
import type { DocumentOut } from "@/types/api";

export type Scope = Pick<DocumentOut, "id" | "filename">[];

/** Limits questions to some documents. An empty scope means all of them. */
export function DocumentPicker({ value, onChange }: { value: Scope; onChange: (s: Scope) => void }) {
  const [open, setOpen] = useState(false);
  const [docs, setDocs] = useState<DocumentOut[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const label = !value.length ? "all documents" : value.length === 1 ? value[0].filename : `${value.length} documents`;

  async function show() {
    setOpen(true); setError(null);
    try {
      const ready = (await api.documents(100)).items.filter((d) => d.ingestion_status === "indexed");
      setDocs(ready);
      onChange(value.filter((v) => ready.some((d) => d.id === v.id))); // forget documents deleted since
    } catch (e) { setError((e as Error).message); }
  }

  return (
    <>
      <Button variant="outline" className="min-w-0 shrink px-3" aria-label={`Search in: ${label}`} onClick={show}><FileText /><span className="truncate">{label[0].toUpperCase() + label.slice(1)}</span></Button>
      <Sheet open={open} onOpenChange={setOpen} title="Search in" subtitle="Pick the documents to ask about. With none picked, all are searched.">
        {error ? <p role="alert" className="text-sm text-bad">Couldn't load your documents: {error}</p>
          : !docs ? <SkeletonRows label="Loading documents" />
          : !docs.length ? <Empty title="No indexed documents">Upload one on the Documents page first.</Empty>
          : (
            <div className="space-y-1">
              {docs.map((d) => (
                <label key={d.id} className="flex cursor-pointer items-center gap-3 rounded-md px-3 py-2.5 text-sm transition-colors hover:bg-elevated">
                  <input type="checkbox" className="size-4 shrink-0 accent-brand" checked={value.some((v) => v.id === d.id)}
                    onChange={(e) => onChange(e.target.checked ? [...value, { id: d.id, filename: d.filename }] : value.filter((v) => v.id !== d.id))} />
                  <span className="min-w-0 break-words">{d.filename}</span>
                </label>
              ))}
              {value.length > 0 && <Button variant="ghost" size="sm" className="mt-2" onClick={() => onChange([])}>Search all documents</Button>}
            </div>
          )}
      </Sheet>
    </>
  );
}
