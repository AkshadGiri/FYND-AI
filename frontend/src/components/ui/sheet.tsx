import * as D from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const OVERLAY = "fixed inset-0 bg-black/60 data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out";

export function Sheet({ open, onOpenChange, title, subtitle, side = "right", wide, children }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: ReactNode; subtitle?: ReactNode; side?: "left" | "right"; wide?: boolean; children: ReactNode;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className={cn(OVERLAY, "z-40")} />
        <D.Content {...(subtitle ? {} : { "aria-describedby": undefined })}
          className={cn("fixed inset-y-0 z-50 flex flex-col border-border-strong bg-sidebar shadow-panel focus:outline-none",
            side === "right" ? cn(wide ? "max-w-3xl" : "max-w-xl", "right-0 w-full border-l data-[state=open]:animate-in-right data-[state=closed]:animate-out-right")
              : "left-0 w-[85%] max-w-xs border-r data-[state=open]:animate-in-left data-[state=closed]:animate-out-left")}>
          <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
            <div className="min-w-0">
              <D.Title className="truncate text-section">{title}</D.Title>
              {subtitle && <D.Description className="mt-0.5 text-meta text-muted-foreground">{subtitle}</D.Description>}
            </div>
            <D.Close className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close"><X className="size-4" /></D.Close>
          </div>
          <div className="scrollbar-thin flex-1 overflow-y-auto px-5 py-4">{children}</div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
