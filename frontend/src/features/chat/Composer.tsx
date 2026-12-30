import { useEffect, type RefObject } from "react";
import { ArrowUp, Square } from "lucide-react";
import { Button, Select } from "@/components/ui/primitives";
import { DocumentPicker, type Scope } from "@/features/chat/DocumentPicker";
import { STRATEGY_LABEL } from "@/lib/utils";
import type { Mode } from "@/types/api";

export function Composer({ input, value, onChange, mode, onMode, scope, onScope, busy, disabled, onSend, onStop }: {
  input: RefObject<HTMLTextAreaElement | null>; value: string; onChange: (v: string) => void; mode: Mode; onMode: (m: Mode) => void;
  scope: Scope; onScope: (s: Scope) => void; busy: boolean; disabled: boolean; onSend: () => void; onStop: () => void;
}) {
  useEffect(() => { // grow with the question, up to the CSS maximum
    const el = input.current;
    if (el) { el.style.height = "auto"; el.style.height = `${el.scrollHeight}px`; }
  }, [value, input]);
  return (
    <div className="px-3 pb-3 sm:px-5 sm:pb-5">
      <div className="mx-auto max-w-3xl rounded-xl border border-border-strong bg-card shadow-panel transition-colors focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/25">
        <textarea ref={input} value={value} onChange={(e) => onChange(e.target.value)} rows={1} aria-label="Question" placeholder="Ask your documents…" maxLength={2000}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); onSend(); } }}
          className="scrollbar-thin block max-h-48 min-h-[3.25rem] w-full resize-none bg-transparent px-4 pb-1 pt-3.5 text-base placeholder:text-muted-foreground focus:outline-none" />
        <div className="flex items-center gap-2 p-2">
          <Select value={mode} onChange={(e) => onMode(e.target.value as Mode)} aria-label="Retrieval mode" title="How passages are found" className="h-9 shrink-0 bg-elevated">
            {Object.entries(STRATEGY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
          <DocumentPicker value={scope} onChange={onScope} />
          <span className="ml-auto hidden shrink-0 text-meta text-muted-foreground md:inline"><kbd className="rounded-sm border border-border-strong bg-elevated px-1.5 py-0.5 font-sans">Enter</kbd> to send</span>
          {busy ? <Button size="icon" className="ml-auto size-9 md:ml-0" variant="outline" onClick={onStop} aria-label="Stop"><Square /></Button>
            : <Button size="icon" className="ml-auto size-9 md:ml-0" onClick={onSend} disabled={!value.trim() || disabled} aria-label="Send"><ArrowUp /></Button>}
        </div>
      </div>
    </div>
  );
}
