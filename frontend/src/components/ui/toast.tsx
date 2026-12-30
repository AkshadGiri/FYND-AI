import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";

let push: ((text: string) => void) | null = null;
/** Confirms something that worked. Errors stay on the page, next to what failed. */
export const toast = (text: string) => push?.(text);

export function ToastHost() {
  const [items, setItems] = useState<{ id: number; text: string }[]>([]);
  useEffect(() => {
    let id = 0;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    push = (text) => {
      const item = { id: id++, text };
      setItems((x) => [...x.slice(-2), item]);
      const t = setTimeout(() => { timers.delete(t); setItems((x) => x.filter((i) => i !== item)); }, 3500);
      timers.add(t);
    };
    return () => { push = null; timers.forEach(clearTimeout); };
  }, []);
  return (
    <div role="status" className="pointer-events-none fixed inset-x-4 bottom-24 z-[65] flex flex-col items-center gap-2">
      {items.map((i) => (
        <div key={i.id} className="flex max-w-sm animate-rise items-center gap-2.5 rounded-lg border border-border-strong bg-elevated px-4 py-2.5 text-sm shadow-panel">
          <CheckCircle2 className="size-4 shrink-0 text-good" /><span className="min-w-0 break-words">{i.text}</span>
        </div>
      ))}
    </div>
  );
}
