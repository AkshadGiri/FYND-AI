import { Tooltip } from "@/components/ui/tooltip";
import type { Day } from "@/lib/activity";
import { plural } from "@/lib/utils";

const SERIES = [{ key: "conversations", label: "Conversations started", cls: "bg-brand" }, { key: "documents", label: "Documents added", cls: "bg-[var(--series-3)]" }] as const;
const short = (d: Date) => d.toLocaleDateString(undefined, { day: "numeric", month: "short" });

/** Two counts per day. Each day is one focusable group, so the values are reachable without a mouse. */
export function ActivityChart({ days }: { days: Day[] }) {
  const max = Math.max(...days.flatMap((d) => [d.conversations, d.documents]), 2);
  const top = Math.ceil(max / 2) * 2;
  return (
    <figure>
      <figcaption className="mb-4 flex flex-wrap gap-x-5 gap-y-1 text-meta text-muted-foreground">
        {SERIES.map((s) => <span key={s.key} className="flex items-center gap-2"><span className={`size-2.5 rounded-sm ${s.cls}`} />{s.label}</span>)}
      </figcaption>
      <div className="flex gap-3">
        <div aria-hidden className="flex h-40 flex-col justify-between text-right text-xs tabular-nums text-muted-foreground"><span className="-mt-2">{top}</span><span>{top / 2}</span><span className="-mb-2">0</span></div>
        <div className="min-w-0 flex-1">
          <ul className="flex h-40 border-b border-border-strong bg-[linear-gradient(to_bottom,var(--border)_1px,transparent_1px)] bg-[length:100%_50%]">
            {days.map((d) => {
              const text = `${short(d.date)}: ${plural(d.conversations, "conversation")}, ${plural(d.documents, "document")}`;
              return (
                <li key={d.date.toISOString()} className="h-full min-w-0 flex-1">
                  <Tooltip content={text}>
                    <button type="button" aria-label={text} className="flex h-full w-full cursor-default items-end justify-center gap-0.5 rounded-sm px-[8%] hover:bg-muted/50">
                      {SERIES.map((s) => <span key={s.key} className={`max-w-3 flex-1 rounded-t-[3px] ${s.cls}`} style={{ height: d[s.key] ? `${(d[s.key] / top) * 100}%` : 0 }} />)}
                    </button>
                  </Tooltip>
                </li>
              );
            })}
          </ul>
          <div aria-hidden className="mt-2 flex justify-between text-xs text-muted-foreground"><span>{short(days[0].date)}</span><span>{short(days[Math.floor(days.length / 2)].date)}</span><span>Today</span></div>
        </div>
      </div>
    </figure>
  );
}
