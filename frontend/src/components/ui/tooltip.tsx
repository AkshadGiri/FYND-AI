import * as T from "@radix-ui/react-tooltip";
import type { ReactNode } from "react";
import { Info } from "lucide-react";

/** Shown on hover and on keyboard focus. The trigger must be focusable. */
export function Tooltip({ content, side = "top", children }: { content: ReactNode; side?: T.TooltipContentProps["side"]; children: ReactNode }) {
  return (
    <T.Provider delayDuration={250}>
      <T.Root>
        <T.Trigger asChild>{children}</T.Trigger>
        <T.Portal>
          <T.Content side={side} sideOffset={8} collisionPadding={12} className="z-[70] max-w-xs animate-pop rounded-lg border border-border-strong bg-elevated px-3 py-2 text-xs leading-relaxed text-foreground shadow-panel">{content}</T.Content>
        </T.Portal>
      </T.Root>
    </T.Provider>
  );
}

/** A small "i" that explains a technical term. */
export const Explain = ({ term, children }: { term: string; children: ReactNode }) => (
  <Tooltip content={children}><button type="button" aria-label={`About ${term}`} className="inline-grid size-5 place-items-center rounded-full text-muted-foreground hover:text-foreground"><Info className="size-3.5" /></button></Tooltip>
);
