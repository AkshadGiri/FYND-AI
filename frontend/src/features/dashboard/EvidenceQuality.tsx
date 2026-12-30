import { plural } from "@/lib/utils";

const PARTS = [
  { key: "verified", label: "Citations match sources", cls: "bg-good" },
  { key: "partially_verified", label: "Some citations don't match", cls: "bg-warn" },
  { key: "failed", label: "Validation failed", cls: "bg-bad" },
  { key: "insufficient_evidence", label: "Not enough evidence, so no answer", cls: "bg-muted-foreground/60" },
];

/** How the citation check judged every answer so far. */
export function EvidenceQuality({ statuses }: { statuses: Record<string, number> }) {
  const known = new Set(PARTS.map((p) => p.key));
  const other = Object.entries(statuses).filter(([k]) => !known.has(k)).reduce((n, [, v]) => n + v, 0);
  const parts = [...PARTS.map((p) => ({ ...p, n: statuses[p.key] ?? 0 })), { key: "other", label: "Other", cls: "bg-muted-foreground/30", n: other }].filter((p) => p.n > 0 || p.key === "verified");
  const total = parts.reduce((n, p) => n + p.n, 0);
  return (
    <div>
      <p className="text-meta text-muted-foreground">Every answer is checked against the passages it cites. {plural(total, "answer")} so far.</p>
      <div aria-hidden className="mt-4 flex h-2.5 gap-0.5 overflow-hidden rounded-full">{parts.filter((p) => p.n).map((p) => <span key={p.key} className={p.cls} style={{ flexGrow: p.n }} />)}</div>
      <ul className="mt-4 space-y-2.5 text-sm">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-2.5"><span className={`size-2.5 shrink-0 rounded-sm ${p.cls}`} /><span className="min-w-0 flex-1 text-muted-foreground">{p.label}</span><span className="tabular-nums">{p.n}</span></li>
        ))}
      </ul>
    </div>
  );
}
