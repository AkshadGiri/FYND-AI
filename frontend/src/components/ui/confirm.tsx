import * as D from "@radix-ui/react-dialog";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./primitives";
import { OVERLAY } from "./sheet";

interface Question { title: string; body: string; action: string }
type Pending = Question & { answer: (yes: boolean) => void };
let show: ((p: Pending) => void) | null = null;

/** Asks before something that can't be undone. Resolves to false when it is cancelled. Needs <ConfirmHost /> on the page. */
export const confirm = (q: Question) => new Promise<boolean>((answer) => { if (show) show({ ...q, answer }); else answer(window.confirm(`${q.title}\n\n${q.body}`)); });

export function ConfirmHost() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState<Pending | null>(null);
  useEffect(() => {
    show = (p) => { setQ(p); setOpen(true); };
    return () => { show = null; };
  }, []);
  const close = (yes: boolean) => { setOpen(false); q?.answer(yes); };
  return (
    <D.Root open={open} onOpenChange={(o) => !o && close(false)}>
      <D.Portal>
        <D.Overlay className={cn(OVERLAY, "z-[60]")} />
        <D.Content role="alertdialog" className="fixed inset-x-4 top-[30%] z-[60] mx-auto max-w-md animate-pop rounded-xl border border-border-strong bg-elevated p-5 shadow-panel focus:outline-none data-[state=closed]:animate-fade-out">
          <D.Title className="break-words text-section">{q?.title}</D.Title>
          <D.Description className="mt-2 text-sm leading-relaxed text-muted-foreground">{q?.body}</D.Description>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => close(false)}>Cancel</Button>
            <Button variant="danger" onClick={() => close(true)}>{q?.action}</Button>
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
