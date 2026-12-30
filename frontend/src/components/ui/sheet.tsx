import * as D from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Sheet({ open, onOpenChange, title, subtitle, side = "right", children }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: ReactNode; subtitle?: ReactNode; side?: "left" | "right"; children: ReactNode;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <D.Content {...(subtitle ? {} : { "aria-describedby": undefined })}
          className={cn("fixed inset-y-0 z-50 flex flex-col border-border bg-card shadow-2xl focus:outline-none", side === "right" ? "right-0 w-full max-w-xl border-l" : "left-0 w-[85%] max-w-xs border-r")}>
          <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
            <div className="min-w-0">
              <D.Title className="truncate text-sm font-semibold">{title}</D.Title>
              {subtitle && <D.Description className="mt-0.5 text-xs text-muted-foreground">{subtitle}</D.Description>}
            </div>
            <D.Close className="rounded p-1.5 text-muted-foreground hover:bg-muted" aria-label="Close"><X className="size-4" /></D.Close>
          </div>
          <div className="scrollbar-thin flex-1 overflow-y-auto px-5 py-4">{children}</div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
