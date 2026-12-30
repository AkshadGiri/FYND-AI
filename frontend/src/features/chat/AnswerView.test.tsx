import { fireEvent, render, screen, within } from "@testing-library/react";
import { AnswerView } from "./AnswerView";
import type { Citation, ParagraphValidation, Validation } from "@/types/api";

const cites: Citation[] = [
  { id: 1, chunk_id: "c1", document_id: "d", document_name: "guide.pdf", page_number: 12, chunk_index: 0, content: "x", rerank_score: 1, cited: true },
  { id: 2, chunk_id: "c2", document_id: "d", document_name: "guide.pdf", page_number: 13, chunk_index: 1, content: "y", rerank_score: 1, cited: true },
];
const para = (text: string, status: string): ParagraphValidation => ({ index: 0, text, status, cited_ids: [], invalid_ids: [], support_score: null, issues: [], entailment: null });
const validation = (...paragraphs: ParagraphValidation[]): Validation =>
  ({ status: "failed", citation_coverage: 0.5, supported_ratio: 0.5, invalid_citations: [], cited_sources: [1], feedback: [], paragraphs });
const show = (text: string, v?: Validation, onCite = vi.fn()) => { const r = render(<AnswerView text={text} citations={cites} validation={v} onCite={onCite} />); return { ...r, onCite }; };

it("renders clickable citations and flags invalid ids", () => {
  const { onCite } = show("Indexes help [1]. Also [9].");
  fireEvent.click(screen.getByRole("button", { name: "1" }));
  expect(onCite).toHaveBeenCalledWith(cites[0]);
  expect(screen.getByTitle(/Invalid citation/)).toHaveTextContent("9");
});

it("marks each paragraph with its validation status", () => {
  show("Supported claim [1].\n\nUncited claim.", validation(para("Supported claim [1].", "supported"), para("Uncited claim.", "missing_citation")));
  expect(screen.getByTitle(/Supported by cited passage/)).toBeInTheDocument();
  expect(screen.getByTitle(/Missing citation/)).toBeInTheDocument();
});

it("does not show paragraphs that the server removed from a failed answer", () => {
  show("Supported claim [1].", validation(para("Supported claim [1].", "supported"), para("Invented claim [1].", "unsupported")));
  expect(screen.queryByText(/Invented claim/)).not.toBeInTheDocument();
  expect(screen.getByTitle(/Supported by cited passage/)).toBeInTheDocument();
});

it("renders Markdown with citations inside it", () => {
  const { container, onCite } = show("## Summary\n\nUse **bold [1]** and `kubectl [1]`:\n- first [1]\n- second [1, 2]\n\n| a | b |\n|---|---|\n| x | y [2] |",
    validation(para("## Summary", "non_factual"), para("Use **bold [1]** and `kubectl [1]`:", "supported"), para("- first [1]", "supported"), para("- second [1, 2]", "unsupported"),
      para("| a | b | |---|---| | x | y [2] |", "supported")));
  expect(screen.getByRole("heading", { name: "Summary" })).toBeInTheDocument();
  expect(container.querySelector("strong")).toHaveTextContent("bold 1");
  expect(container.querySelector("code")).toHaveTextContent("kubectl [1]"); // code is left alone
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getAllByTitle(/Supported by cited passage/)).toHaveLength(3);
  expect(screen.getAllByTitle(/Not supported/)).toHaveLength(1); // one marker per list item
  fireEvent.click(within(screen.getByRole("table")).getByRole("button", { name: "2" }));
  expect(onCite).toHaveBeenCalledWith(cites[1]);
});

it("keeps a code block with blank lines in one piece, and numbering across items", () => {
  const { container } = show("```\nline one\n\nline two\n```\n\nSteps:\n1. one [1]\n2. two [1]");
  expect(container.querySelectorAll("pre")).toHaveLength(1);
  expect(container.querySelector("pre")!.textContent).toBe("line one\n\nline two\n");
  expect(container.querySelectorAll("ol")[1]).toHaveAttribute("start", "2");
});

it("never renders raw HTML, images or script links", () => {
  const { container } = show('<img src=x onerror="alert(1)"><script>alert(2)</script>\n\n![track](https://evil.example/p.png) [click](javascript:alert(3)) [ok](https://example.com)');
  expect(container.querySelector("img, script")).toBeNull();
  expect(container.innerHTML).not.toContain('href="javascript');
  expect(screen.getByRole("link", { name: "ok" })).toHaveAttribute("rel", expect.stringContaining("noopener"));
});
