import { Link } from "react-router-dom";
import { Upload } from "lucide-react";
import { EvidenceFigure } from "@/components/Brand";
import { Button } from "@/components/ui/primitives";

const STARTERS = ["What does [term] mean?", "How does [topic] work?", "What is the difference between [A] and [B]?"];

/** Starters are patterns, because the app can't know what is in your files: the first bracket gets selected to type over. */
export function ChatWelcome({ noDocuments, onPick }: { noDocuments: boolean; onPick: (text: string) => void }) {
  return (
    <div className="pt-4 text-center sm:pt-10">
      <EvidenceFigure className="mx-auto w-full max-w-[17rem] sm:max-w-xs" />
      <h2 className="mt-6 text-balance text-2xl font-semibold tracking-[-0.025em] sm:text-[1.75rem]">Discover what your documents know.</h2>
      <p className="mx-auto mt-3 max-w-md text-balance text-muted-foreground">Ask complex questions. Explore evidence. Get answers you can verify.</p>
      {noDocuments ? (
        <div className="mt-7"><p className="mb-3 text-sm text-muted-foreground">There is nothing to search yet.</p><Button asChild><Link to="/documents"><Upload />Upload documents</Link></Button></div>
      ) : (
        <div className="mt-7">
          <p className="mb-3 text-sm text-muted-foreground">Start from a question and fill in the brackets.</p>
          <div className="flex flex-wrap justify-center gap-2">
            {STARTERS.map((s) => <button key={s} onClick={() => onPick(s)} className="rounded-md border border-border-strong bg-card px-3.5 py-2 text-sm transition-colors hover:border-brand hover:bg-elevated">{s}</button>)}
          </div>
        </div>
      )}
    </div>
  );
}
