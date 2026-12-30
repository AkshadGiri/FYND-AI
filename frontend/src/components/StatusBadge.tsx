import type React from "react";
import { AlertTriangle, CheckCircle2, CircleSlash, ShieldAlert, Loader2 } from "lucide-react";
import { Badge } from "./ui/primitives";

const MAP: Record<string, { tone: "good" | "warn" | "bad" | "neutral" | "primary"; label: string; icon: React.ReactElement }> = {
  verified: { tone: "good", label: "Citations match sources", icon: <CheckCircle2 /> },
  partially_verified: { tone: "warn", label: "Some citations don't match", icon: <AlertTriangle /> },
  failed: { tone: "bad", label: "Validation failed", icon: <ShieldAlert /> },
  insufficient_evidence: { tone: "neutral", label: "Insufficient evidence", icon: <CircleSlash /> },
  validating: { tone: "primary", label: "Validating citations", icon: <Loader2 className="animate-spin" /> },
  stopped: { tone: "warn", label: "Stopped", icon: <CircleSlash /> },
  indexed: { tone: "good", label: "Indexed", icon: <CheckCircle2 /> },
  processing: { tone: "primary", label: "Processing", icon: <Loader2 className="animate-spin" /> },
  pending: { tone: "neutral", label: "Queued", icon: <Loader2 className="animate-spin" /> },
  running: { tone: "primary", label: "Running", icon: <Loader2 className="animate-spin" /> },
  completed: { tone: "good", label: "Completed", icon: <CheckCircle2 /> },
  skipped: { tone: "neutral", label: "Skipped", icon: <CircleSlash /> },
  uploaded: { tone: "good", label: "Uploaded", icon: <CheckCircle2 /> },
  uploading: { tone: "primary", label: "Uploading", icon: <Loader2 className="animate-spin" /> },
  waiting: { tone: "neutral", label: "Waiting", icon: <Loader2 /> },
  duplicate: { tone: "warn", label: "Duplicate", icon: <CircleSlash /> },
  rejected: { tone: "bad", label: "Rejected", icon: <ShieldAlert /> },
  error: { tone: "bad", label: "Error", icon: <ShieldAlert /> },
};

export function StatusBadge({ status }: { status: string | null | undefined }) {
  const m = MAP[status ?? ""] ?? { tone: "neutral" as const, label: status ?? "unknown", icon: <CircleSlash /> };
  return <Badge tone={m.tone}>{m.icon}{m.label}</Badge>;
}

export const PARA_STATUS: Record<string, { cls: string; label: string }> = {
  supported: { cls: "bg-emerald-400", label: "Supported by cited passage" },
  weakly_supported: { cls: "bg-amber-400", label: "Weakly supported" },
  unsupported: { cls: "bg-red-400", label: "Not supported by cited passage" },
  missing_citation: { cls: "bg-red-400", label: "Missing citation" },
  invalid_citation: { cls: "bg-red-400", label: "Invalid citation id" },
  non_factual: { cls: "bg-zinc-600", label: "Non-factual (heading / lead-in)" },
};
