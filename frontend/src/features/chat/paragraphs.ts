import type { ParagraphValidation } from "@/types/api";

export interface Unit { text: string; v: ParagraphValidation | null; item: boolean }

const ITEM = /^\s*([-*•]|\d+[.)])\s+/;
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const WORST = ["invalid_citation", "unsupported", "missing_citation", "weakly_supported", "supported", "non_factual"];

/** Same rules as split_paragraphs() in the backend's citation_validator.py. */
function split(block: string): string[] {
  const lines = block.split("\n").filter((l) => l.trim());
  return lines.length > 1 && lines.slice(1).every((l) => ITEM.test(l)) ? lines.map((l) => l.trim()) : [block];
}

/**
 * The answer's paragraphs, each with its validation result. The answer text decides what is shown: a failed
 * answer's validation also lists the paragraphs that the server removed.
 */
export function answerUnits(text: string, paragraphs: ParagraphValidation[] = []): Unit[] {
  const left = [...paragraphs];
  const take = (part: string) => {
    const i = left.findIndex((p) => flat(p.text) === flat(part));
    return i < 0 ? null : left.splice(i, 1)[0];
  };
  const units: Unit[] = [];
  const blocks = text.trim().split(/\n[^\S\n]*\n/).filter((b) => b.trim());
  for (let i = 0; i < blocks.length; i++) {
    const parts = split(blocks[i]);
    let whole = blocks[i];
    if (whole.includes("```")) { // a code block may contain blank lines: keep it together
      while ((whole.match(/```/g) ?? []).length % 2 && i + 1 < blocks.length) { whole += `\n\n${blocks[++i]}`; parts.push(...split(blocks[i])); }
      const found = parts.map(take).filter((v) => v !== null);
      units.push({ text: whole, item: false, v: found.sort((a, b) => WORST.indexOf(a.status) - WORST.indexOf(b.status))[0] ?? null });
    } else {
      for (const p of parts) units.push({ text: p.replace(/^•\s+/, "- "), v: take(p), item: parts.length > 1 && ITEM.test(p) });
    }
  }
  return units;
}
