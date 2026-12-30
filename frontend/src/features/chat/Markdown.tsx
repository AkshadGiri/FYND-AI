import { memo, useMemo } from "react";
import ReactMarkdown, { type Components, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { Citation } from "@/types/api";

interface HastNode { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: HastNode[] }

const CITE = /\[(\d+(?:\s*,\s*\d+)*)\]/g;

/** Turns `[1]` and `[1, 2]` in text (never in code or links) into <cite n="1"> elements. */
function rehypeCitations() {
  const visit = (node: HastNode) => {
    node.children = node.children?.flatMap((child): HastNode[] => {
      if (child.type === "text") return splitCitations(child.value ?? "");
      if (!["code", "pre", "a"].includes(child.tagName ?? "")) visit(child);
      return [child];
    });
  };
  return (tree: unknown) => visit(tree as HastNode);
}

function splitCitations(text: string): HastNode[] {
  const out: HastNode[] = [];
  let last = 0;
  for (const m of text.matchAll(CITE)) {
    if (m.index > last) out.push({ type: "text", value: text.slice(last, m.index) });
    for (const n of m[1].split(/\s*,\s*/)) out.push({ type: "element", tagName: "cite", properties: { n }, children: [{ type: "text", value: n }] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ type: "text", value: text.slice(last) });
  return out;
}

const heading = ({ children }: { children?: React.ReactNode }) => <h4 className="font-semibold text-foreground">{children}</h4>;

const BASE: Components = {
  h1: heading, h2: heading, h3: heading, h4: heading, h5: heading, h6: heading,
  ul: ({ children }) => <ul className="list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children, start }) => <ol start={start} className="list-decimal space-y-1 pl-5">{children}</ol>,
  a: ({ children, href }) => <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline underline-offset-2">{children}</a>,
  // Loading a remote image would tell its host who is reading, so only the description is shown.
  img: ({ alt }) => (alt ? <span className="text-muted-foreground">[image: {alt}]</span> : null),
  pre: ({ children }) => <pre className="scrollbar-thin overflow-x-auto rounded-md border border-border bg-background p-3 font-mono text-[max(11px,0.85em)] [&_code]:bg-transparent [&_code]:p-0">{children}</pre>,
  code: ({ children }) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-[max(11px,0.9em)]">{children}</code>,
  blockquote: ({ children }) => <blockquote className="border-l-2 border-border pl-3 text-muted-foreground">{children}</blockquote>,
  table: ({ children }) => <div className="scrollbar-thin overflow-x-auto"><table className="w-full border-collapse text-[max(11px,0.9em)]">{children}</table></div>,
  th: ({ children }) => <th className="border border-border bg-muted px-2 py-1 text-left font-medium">{children}</th>,
  td: ({ children }) => <td className="border border-border px-2 py-1 align-top">{children}</td>,
};
const REMARK: Options["remarkPlugins"] = [remarkGfm];
const REHYPE: Options["rehypePlugins"] = [rehypeCitations];

/** Markdown without raw HTML: tags in the text are shown as text. Pass `cites` to make `[n]` clickable. */
export const Markdown = memo(function Markdown({ text, cites, onCite, className }: {
  text: string; cites?: Map<number, Citation>; onCite?: (c: Citation) => void; className?: string;
}) {
  const components = useMemo<Components>(() => (!cites ? BASE : {
    ...BASE,
    cite: ({ node }) => {
      const n = String(node?.properties.n);
      const c = cites.get(Number(n));
      return c ? (
        <Tooltip content={<><span className="block font-medium">{c.document_name}, {c.page_number ? `page ${c.page_number}` : `chunk ${c.chunk_index + 1}`}</span><span className="mt-1 line-clamp-4 text-muted-foreground">{c.content}</span><span className="mt-1.5 block text-primary">Select to read it in full</span></>}>
          <button type="button" data-cite={n} onClick={() => onCite?.(c)} className="cite-chip mx-0.5 min-w-6 -translate-y-px align-middle before:mr-px before:content-['['] after:ml-px after:content-[']'] hover:bg-brand/30">{n}</button>
        </Tooltip>
      ) : (
        <span title="Invalid citation: not in retrieved context" className="mx-0.5 rounded bg-bad/20 px-1 text-xs text-bad line-through">{n}</span>
      );
    },
  }), [cites, onCite]);
  // "[1]: …" at the start of a line would otherwise be read as a hidden link definition.
  const source = cites ? text.replace(/^(\s*\[\d+\]):/gm, "$1\\:") : text;
  return (
    <div className={cn("space-y-2 break-words", className)}>
      <ReactMarkdown remarkPlugins={REMARK} rehypePlugins={cites ? REHYPE : undefined} components={components}>{source}</ReactMarkdown>
    </div>
  );
});
