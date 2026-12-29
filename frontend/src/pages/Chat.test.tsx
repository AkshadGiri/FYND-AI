import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import Chat from "./Chat";
import { api, streamChat, type StreamHandlers } from "@/services/api";
import type { ChatFinal, ConversationOut } from "@/types/api";

vi.mock("@/services/api", async (orig) => ({ ...(await orig<typeof import("@/services/api")>()), streamChat: vi.fn() }));

interface Call { body: Record<string, unknown>; h: StreamHandlers; signal: AbortSignal; end: () => void }
let calls: Call[];

const conv = (id: string, question: string): ConversationOut => ({
  id, title: `title ${id}`, created_at: "2026-01-01T00:00:00Z",
  messages: [
    { id: `${id}-u`, role: "user", content: question, citations: [], validation_status: null, validation: null, trace: null, retrieval_latency_ms: null, generation_latency_ms: null, created_at: "" },
    { id: `${id}-a`, role: "assistant", content: `answer ${id}`, citations: [], validation_status: "verified", validation: null, trace: null, retrieval_latency_ms: 1, generation_latency_ms: 1, created_at: "" },
  ],
});
const page = (items: ConversationOut[]) => ({ items, total: items.length, limit: 30, offset: 0 });
const final = (answer: string): ChatFinal => ({ conversation_id: "c", message_id: "m", answer, status: "verified", generation_mode: "llm", warning: null, citations: [], validation: null, attempts: 1, usage: {}, timings_ms: {} });

beforeEach(() => {
  calls = [];
  Element.prototype.scrollIntoView = vi.fn();
  vi.mocked(streamChat).mockReset().mockImplementation((body, h, signal) => new Promise<void>((resolve, reject) => {
    signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    calls.push({ body, h, signal: signal!, end: resolve });
  }));
  vi.spyOn(api, "history").mockResolvedValue(page([conv("one", "first?"), conv("two", "second?")]));
  vi.spyOn(api, "conversation").mockImplementation(async (id) => page([conv(id, `question ${id}`)]));
});
afterEach(() => vi.restoreAllMocks());

async function ask(text: string) {
  fireEvent.change(screen.getByPlaceholderText(/Ask a question/), { target: { value: text } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Send" })); });
}

it("survives scrollIntoView returning a Promise (Chrome/Edge 150+)", async () => {
  Element.prototype.scrollIntoView = vi.fn(() => Promise.resolve()) as unknown as typeof Element.prototype.scrollIntoView;
  const view = render(<Chat />);
  await ask("hello");
  act(() => calls[0].h.onToken?.("partial"));
  expect(screen.getByText("partial")).toBeInTheDocument();
  view.unmount();
});

it("aborts on New conversation and ignores late events from the old stream", async () => {
  render(<Chat />);
  await ask("old question");
  fireEvent.click(screen.getByRole("button", { name: /New conversation/ }));
  expect(calls[0].signal.aborted).toBe(true);
  expect(screen.queryByText("old question")).not.toBeInTheDocument();

  await ask("new question");
  act(() => {
    calls[0].h.onMeta?.({ conversation_id: "old-conv" });
    calls[0].h.onToken?.("LEAK");
    calls[0].h.onFinal?.(final("LEAK"));
    calls[1].h.onToken?.("fresh");
  });
  expect(screen.queryByText(/LEAK/)).not.toBeInTheDocument();
  expect(screen.getByText("fresh")).toBeInTheDocument();
  expect(calls[1].body.conversation_id).toBeNull();
  expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument(); // the old stream must not clear the new busy state
});

it("aborts when another conversation is opened, leaving its turns untouched", async () => {
  render(<Chat />);
  await ask("old question");
  await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "title one" })); });
  expect(calls[0].signal.aborted).toBe(true);
  act(() => calls[0].h.onToken?.("LEAK"));
  expect(await screen.findByText("answer one")).toBeInTheDocument();
  expect(screen.queryByText(/LEAK/)).not.toBeInTheDocument();
});

it("shows the last conversation clicked even if an earlier one loads later", async () => {
  const resolve: Record<string, () => void> = {};
  vi.mocked(api.conversation).mockImplementation((id) => new Promise((r) => { resolve[id] = () => r(page([conv(id, `question ${id}`)])); }));
  render(<Chat />);
  fireEvent.click(await screen.findByRole("button", { name: "title one" }));
  fireEvent.click(screen.getByRole("button", { name: "title two" }));
  await act(async () => { resolve.two(); });
  await act(async () => { resolve.one(); });
  expect(screen.getByText("answer two")).toBeInTheDocument();
  expect(screen.queryByText("answer one")).not.toBeInTheDocument();
});

it("aborts on unmount", async () => {
  const view = render(<Chat />);
  await ask("q");
  view.unmount();
  expect(calls[0].signal.aborted).toBe(true);
});

it("Stop keeps the partial text, labels it unvalidated, and Retry asks again", async () => {
  render(<Chat />);
  await ask("my question");
  act(() => { calls[0].h.onMeta?.({ conversation_id: "c1" }); calls[0].h.onToken?.("half an ans"); });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Stop" })); });
  expect(calls[0].signal.aborted).toBe(true);
  expect(screen.getByText("Stopped")).toBeInTheDocument();
  expect(screen.getByText("half an ans")).toBeInTheDocument();
  expect(screen.getByText(/not validated/i)).toBeInTheDocument();
  act(() => calls[0].h.onFinal?.(final("LEAK")));
  expect(screen.queryByText("LEAK")).not.toBeInTheDocument();

  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Retry" })); });
  expect(calls[1].body).toMatchObject({ query: "my question", conversation_id: "c1" });
  expect(screen.getAllByText("my question")).toHaveLength(1);
  expect(screen.queryByText("half an ans")).not.toBeInTheDocument();
  act(() => calls[1].h.onFinal?.(final("full answer")));
  expect(screen.getByText("full answer")).toBeInTheDocument();
});

it("does not hang on Generating when the connection drops without a final event", async () => {
  render(<Chat />);
  await ask("q");
  await act(async () => { calls[0].end(); });
  await waitFor(() => expect(screen.getByText(/connection ended/i)).toBeInTheDocument());
  expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
});
