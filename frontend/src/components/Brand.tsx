import { useId } from "react";
import { cn } from "@/lib/utils";

/** The mark is a citation: one highlighted passage between brackets. */
export function Mark({ className }: { className?: string }) {
  const id = useId(); // the logo is on the page twice (sidebar and phone header)
  return (
  <svg viewBox="0 0 32 32" aria-hidden className={cn("size-8 shrink-0", className)} fill="none">
    <defs><linearGradient id={id} x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse"><stop stopColor="#B49AFF" /><stop offset="1" stopColor="#5B8CFF" /></linearGradient></defs>
    <path d="M11 4H5v24h6M21 4h6v24h-6" stroke={`url(#${id})`} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
    <path d="M11.5 11h9M11.5 21h5" stroke="#9CA3B8" strokeWidth="2.5" strokeLinecap="round" />
    <path d="M11.5 16h9" stroke="#F4F5FA" strokeWidth="3.5" strokeLinecap="round" />
  </svg>
  );
}

export function Logo({ compact }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <Mark />
      {!compact && (
        <div className="min-w-0 leading-tight">
          <div className="text-[15px] font-semibold tracking-tight">FYND RAG</div>
          <div className="whitespace-nowrap text-[11px] text-muted-foreground">Find the Evidence. Trust the Answer.</div>
        </div>
      )}
    </div>
  );
}

/** What the product does, in one picture: a passage in a document becomes a citation in an answer. Decorative. */
export const EvidenceFigure = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 440 240" aria-hidden className={className} fill="none">
    <g stroke="rgb(148 163 184 / .24)" className="fill-sidebar">
      <rect x="34" y="14" width="150" height="196" rx="8" opacity=".45" /><rect x="24" y="22" width="150" height="196" rx="8" opacity=".7" /><rect x="14" y="30" width="150" height="196" rx="8" />
    </g>
    <g stroke="#69738A" strokeWidth="4" strokeLinecap="round" opacity=".55"><path d="M34 56h70M34 76h108M34 92h96M34 160h108M34 176h84M34 192h100" /></g>
    <rect x="28" y="106" width="122" height="38" rx="4" className="fill-brand/20" />
    <path d="M36 108h-6v34h6M142 108h6v34h-6" stroke="#B49AFF" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M44 119h90M44 131h62" stroke="#F4F5FA" strokeWidth="4" strokeLinecap="round" />
    <path d="M154 125C214 125 214 112 268 112" stroke="#8B7CFF" strokeWidth="2" pathLength={1} strokeDasharray="1" className="animate-draw" />
    <rect x="240" y="56" width="186" height="128" rx="10" className="fill-elevated" stroke="rgb(148 163 184 / .24)" />
    <path d="M258 80h122M258 96h146M298 112h86M258 144h134M258 160h74" stroke="#9CA3B8" strokeWidth="4" strokeLinecap="round" opacity=".7" />
    <rect x="258" y="102" width="30" height="20" rx="5" className="fill-brand/25" />
    <path d="M267 106.500h-2.500v11h2.500M279 106.500h2.500v11h-2.500M271.500 109.500l2-1.500v8" stroke="#B49AFF" strokeWidth="1.800" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M246 78v82" stroke="#35C995" strokeWidth="3" strokeLinecap="round" />
  </svg>
);
