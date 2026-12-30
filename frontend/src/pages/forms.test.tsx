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

it("has no dangling separator after Precision@5 before the first evaluation", async () => {
  vi.spyOn(api, "stats").mockResolvedValue({ documents: 0, chunks: 0, questions: 0, conversations: 0, avg_retrieval_latency_ms: null, avg_generation_latency_ms: null,
    validation_statuses: {}, stage_latency_ms: {}, latest_evaluation: null, config: {}, llm_configured: false, is_admin: true } as Stats);
  render(<MemoryRouter><Dashboard /></MemoryRouter>);
  expect((await screen.findByText(/^Precision@5/)).textContent).toBe("Precision@5");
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
  expect(screen.getByText(/Rewritten query/)).toBeInTheDocument();
  expect(screen.getByText("Is error PAY-4012 retryable?")).toBeInTheDocument();
  rerender(<InspectorPanel trace={{ ...trace, original_query: trace.query, rewrite: null }} />);
  expect(screen.queryByText(/Rewritten query/)).not.toBeInTheDocument();
});
