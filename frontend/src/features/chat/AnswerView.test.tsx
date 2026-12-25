import { fireEvent, render, screen } from "@testing-library/react";
import { AnswerView } from "./AnswerView";
import type { Citation, Validation } from "@/types/api";

const cites: Citation[] = [{ id: 1, chunk_id: "c1", document_id: "d", document_name: "guide.pdf", page_number: 12, chunk_index: 0, content: "x", rerank_score: 1, cited: true }];

it("renders clickable citations and flags invalid ids", () => {
  const onCite = vi.fn();
  render(<AnswerView text="Indexes help [1]. Also [9]." citations={cites} onCite={onCite} />);
  fireEvent.click(screen.getByRole("button", { name: "1" }));
  expect(onCite).toHaveBeenCalledWith(cites[0]);
  expect(screen.getByTitle(/Invalid citation/)).toHaveTextContent("9");
});

it("marks each paragraph with its validation status", () => {
  const v = { status: "failed", citation_coverage: 0.5, supported_ratio: 0.5, invalid_citations: [], cited_sources: [1], feedback: [],
    paragraphs: [
      { index: 0, text: "Supported claim [1].", status: "supported", cited_ids: [1], invalid_ids: [], support_score: 0.8, issues: [], entailment: null },
      { index: 1, text: "Uncited claim.", status: "missing_citation", cited_ids: [], invalid_ids: [], support_score: null, issues: ["no citation"], entailment: null },
    ] } as Validation;
  render(<AnswerView text="" citations={cites} validation={v} onCite={() => {}} />);
  expect(screen.getByTitle(/Supported by cited passage/)).toBeInTheDocument();
  expect(screen.getByTitle(/Missing citation/)).toBeInTheDocument();
});
