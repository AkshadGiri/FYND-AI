import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Dashboard from "./Dashboard";
import Login from "./Login";
import Settings from "./Settings";
import { InspectorPanel } from "@/features/inspector/InspectorPanel";
import { StatusBadge } from "@/components/StatusBadge";
import { api } from "@/services/api";
import type { RetrievalTrace, Stats } from "@/types/api";

vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: auth.user, accept: vi.fn(), logout: vi.fn(), login: vi.fn(), signup: vi.fn() }) }));
const auth: { user: { email: string } | null } = { user: null };
beforeEach(() => { vi.spyOn(api, "authConfig").mockResolvedValue({ allow_signup: true, password_min_length: 14 }); });

it("sign-up uses the server's password minimum", async () => {
  auth.user = null;
  render(<MemoryRouter><Login /></MemoryRouter>);
  await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "Create an account" })); });
  expect(screen.getByLabelText(/at least 14 characters/)).toHaveAttribute("minLength", "14");
});

it("password change uses the server's password minimum", async () => {
  auth.user = { email: "a@b.co" };
  render(<MemoryRouter><Settings /></MemoryRouter>);
  expect(await screen.findByLabelText(/at least 14 characters/)).toHaveAttribute("minLength", "14");
});

const stats: Stats = { documents: 0, chunks: 0, questions: 0, conversations: 0, avg_retrieval_latency_ms: null, avg_generation_latency_ms: null,
  validation_statuses: {}, stage_latency_ms: {}, latest_evaluation: null, config: {}, llm_configured: false, is_admin: false };
const page = <T,>(items: T[]) => ({ items, total: items.length, limit: 100, offset: 0 });
function overview(s: Partial<Stats>) {
  vi.spyOn(api, "stats").mockResolvedValue({ ...stats, ...s });
  vi.spyOn(api, "documents").mockResolvedValue(page([]));
  vi.spyOn(api, "history").mockResolvedValue(page([{ id: "c", title: "t", created_at: new Date().toISOString(), messages: [] }]));
  vi.spyOn(api, "limits").mockRejectedValue(new Error("x"));
  render(<MemoryRouter><Dashboard /></MemoryRouter>);
}

it("an empty workspace gets onboarding instead of zeros and dashes", async () => {
  overview({});
  expect(await screen.findByRole("heading", { name: "Your research workspace starts here." })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Upload your first document" })).toHaveAttribute("href", "/documents");
  expect(screen.queryByText("Total documents")).not.toBeInTheDocument();
  expect(screen.queryByText("System performance")).not.toBeInTheDocument(); // administrators only
});

it("the overview shows measured values, and words where nothing was measured", async () => {
  overview({ documents: 2, chunks: 9, questions: 3, conversations: 1, avg_retrieval_latency_ms: 42, validation_statuses: { verified: 2, insufficient_evidence: 1 }, is_admin: true });
  expect(await screen.findByText("42 ms")).toBeInTheDocument();
  expect(screen.getByText("Not measured yet")).toBeInTheDocument();
  expect(screen.getByText("In 1 conversation")).toBeInTheDocument();
  expect(screen.getByText(/3 answers so far/)).toBeInTheDocument();
  expect(await screen.findAllByRole("button", { name: /conversations?, 0 documents/ })).toHaveLength(14); // one bar group per day
  expect(screen.getByText("System performance")).toBeInTheDocument();
});

it("says that citations match their sources, not that the answer is verified", () => {
  render(<StatusBadge status="verified" />);
  expect(screen.getByText("Citations match sources")).toBeInTheDocument();
});

it("Inspector shows the rewritten query next to the original", () => {
  const trace: RetrievalTrace = { query: "Is error PAY-4012 retryable?", original_query: "Is it retryable?", rewrite: "llm", mode: "hybrid", config: {},
    vector_results: [], bm25_results: [], fused_results: [], reranked_results: [], final_context: [], timings_ms: {} };
  const { rerender } = render(<InspectorPanel trace={trace} />);
  expect(screen.getByText("Is it retryable?")).toBeInTheDocument();
  expect(screen.getByText(/rewritten by the LLM/)).toBeInTheDocument();
  expect(screen.getByText("Is error PAY-4012 retryable?")).toBeInTheDocument();
  rerender(<InspectorPanel trace={{ ...trace, original_query: trace.query, rewrite: null }} />);
  expect(screen.queryByText(/rewritten by the LLM/)).not.toBeInTheDocument();
});
