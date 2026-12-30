import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import Chat from "./Chat";
import { api, streamChat, type StreamHandlers } from "@/services/api";
import type { ChatFinal, ConversationOut } from "@/types/api";

vi.mock("@/components/ui/confirm", () => ({ confirm: vi.fn(async () => true) }));
vi.mock("@/services/api", async (orig) => ({ ...(await orig<typeof import("@/services/api")>()), streamChat: vi.fn() }));

function Probe() {
  const nav = useNavigate();
  return <><output aria-label="path">{useLocation().pathname}</output><button onClick={() => nav(-1)}>browser back</button></>;
}
const renderChat = (at = "/chat") => render(
  <MemoryRouter initialEntries={["/before", at]} initialIndex={1}><Probe /><Routes><Route path="/before" element="before" /><Route path="/chat/:id?" element={<Chat />} /></Routes></MemoryRouter>);
const path = () => screen.getByLabelText("path").textContent;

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
  vi.spyOn(api, "limits").mockResolvedValue({ max_upload_mb: 1, allowed_types: ["md"], documents_used: 1, max_documents: 25, bytes_used: 1, max_bytes: 9 });
  vi.spyOn(api, "conversation").mockImplementation(async (id) => page([conv(id, `question ${id}`)]));
});
afterEach(() => vi.restoreAllMocks());

async function ask(text: string) {
  fireEvent.change(screen.getByPlaceholderText(/Ask your documents/), { target: { value: text } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Send" })); });
}

it("survives scrollIntoView returning a Promise (Chrome/Edge 150+)", async () => {
  Element.prototype.scrollIntoView = vi.fn(() => Promise.resolve()) as unknown as typeof Element.prototype.scrollIntoView;
  const view = renderChat();
  await ask("hello");
  act(() => calls[0].h.onToken?.("partial"));
  expect(screen.getByText("partial")).toBeInTheDocument();
  view.unmount();
});

it("aborts on New conversation and ignores late events from the old stream", async () => {
  renderChat();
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
  renderChat();
  await ask("old question");
  const one = await screen.findByRole("link", { name: "title one" });
  await act(async () => { fireEvent.click(one); });
  expect(calls[0].signal.aborted).toBe(true);
  act(() => calls[0].h.onToken?.("LEAK"));
  expect(await screen.findByText("answer one")).toBeInTheDocument();
  expect(screen.queryByText(/LEAK/)).not.toBeInTheDocument();
});

it("shows the last conversation clicked even if an earlier one loads later", async () => {
  const resolve: Record<string, () => void> = {};
  vi.mocked(api.conversation).mockImplementation((id) => new Promise((r) => { resolve[id] = () => r(page([conv(id, `question ${id}`)])); }));
  renderChat();
  fireEvent.click(await screen.findByRole("link", { name: "title one" }));
  fireEvent.click(screen.getByRole("link", { name: "title two" }));
  await act(async () => { resolve.two(); });
  await act(async () => { resolve.one(); });
  expect(screen.getByText("answer two")).toBeInTheDocument();
  expect(screen.queryByText("answer one")).not.toBeInTheDocument();
});

it("aborts on unmount", async () => {
  const view = renderChat();
  await ask("q");
  view.unmount();
  expect(calls[0].signal.aborted).toBe(true);
});

it("Stop keeps the partial text, labels it unvalidated, and Retry asks again", async () => {
  renderChat();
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
  renderChat();
  await ask("q");
  await act(async () => { calls[0].end(); });
  await waitFor(() => expect(screen.getByText(/connection ended/i)).toBeInTheDocument());
  expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
});

it("puts a new conversation in the URL without interrupting its answer", async () => {
  renderChat();
  await ask("hello");
  act(() => { calls[0].h.onMeta?.({ conversation_id: "new-1" }); calls[0].h.onToken?.("still going"); });
  expect(path()).toBe("/chat/new-1");
  expect(calls[0].signal.aborted).toBe(false);
  expect(screen.getByText("still going")).toBeInTheDocument();
  expect(api.conversation).not.toHaveBeenCalled();
});

it("restores the conversation in the URL, and Back returns to the previous one", async () => {
  renderChat("/chat/one");
  expect(await screen.findByText("answer one")).toBeInTheDocument();
  const two = await screen.findByRole("link", { name: "title two" });
  await act(async () => { fireEvent.click(two); });
  expect(await screen.findByText("answer two")).toBeInTheDocument();
  expect(path()).toBe("/chat/two");
  await act(async () => { fireEvent.click(screen.getByText("browser back")); });
  expect(await screen.findByText("answer one")).toBeInTheDocument();
  expect(screen.queryByText("answer two")).not.toBeInTheDocument();
  await ask("follow-up");
  expect(calls[0].body.conversation_id).toBe("one");
});

it("says so when the conversation in the URL cannot be opened", async () => {
  vi.mocked(api.conversation).mockRejectedValue(new Error("Conversation not found"));
  renderChat("/chat/gone");
  expect(await screen.findByRole("alert")).toHaveTextContent("Conversation not found");
});

it("renames a conversation", async () => {
  const rename = vi.spyOn(api, "renameConversation").mockImplementation(async (id, title) => ({ ...conv(id, ""), title }));
  renderChat();
  fireEvent.click(await screen.findByRole("button", { name: "Rename title one" }));
  const input = screen.getByRole("textbox", { name: "Conversation title" });
  fireEvent.change(input, { target: { value: "  Payments  " } });
  await act(async () => { fireEvent.submit(input.closest("form")!); });
  expect(rename).toHaveBeenCalledWith("one", "Payments");
  expect(screen.getByRole("link", { name: "Payments" })).toBeInTheDocument();
});

it("deletes the open conversation and leaves it; a failure is shown and nothing disappears", async () => {
  const del = vi.spyOn(api, "deleteConversation").mockRejectedValueOnce(new Error("server down")).mockResolvedValue(undefined);
  renderChat("/chat/one");
  await screen.findByText("answer one");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Delete title one" })); });
  expect(screen.getByRole("alert")).toHaveTextContent("server down");
  expect(screen.getByRole("link", { name: "title one" })).toBeInTheDocument();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Delete title one" })); });
  expect(del).toHaveBeenCalledTimes(2);
  expect(path()).toBe("/chat");
  expect(screen.queryByRole("link", { name: "title one" })).not.toBeInTheDocument();
  expect(screen.queryByText("answer one")).not.toBeInTheDocument();
});

it("loads older conversations on request", async () => {
  vi.mocked(api.history).mockImplementation(async (offset = 0) => ({ items: offset ? [conv("two", ""), conv("three", "")] : [conv("one", ""), conv("two", "")], total: 3, limit: 2, offset }));
  renderChat();
  const older = await screen.findByRole("button", { name: "Load older" });
  await act(async () => { fireEvent.click(older); });
  expect(api.history).toHaveBeenLastCalledWith(2);
  expect(screen.getAllByRole("link").map((l) => l.textContent)).toEqual(["title one", "title two", "title three"]);
  expect(screen.queryByRole("button", { name: "Load older" })).not.toBeInTheDocument();
});

it("asks only the documents that were picked", async () => {
  const doc = (id: string, status = "indexed") => ({ id, filename: `${id}.md`, file_type: "md", file_hash: "", file_size: 1, ingestion_status: status, ingestion_error: null, total_chunks: 1, total_pages: null, metadata: {}, created_at: "", updated_at: "" }) as never;
  vi.spyOn(api, "documents").mockResolvedValue({ items: [doc("a"), doc("b"), doc("c", "failed")], total: 3, limit: 100, offset: 0 });
  renderChat();
  fireEvent.click(await screen.findByRole("button", { name: "Search in: all documents" }));
  fireEvent.click(await screen.findByRole("checkbox", { name: "b.md" }));
  expect(screen.queryByRole("checkbox", { name: "c.md" })).not.toBeInTheDocument(); // not searchable
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.getByRole("button", { name: "Search in: b.md" })).toBeInTheDocument();
  await ask("q");
  expect(calls[0].body.document_ids).toEqual(["b"]);
});

it("offers the conversations in a drawer on small screens", async () => {
  renderChat();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Conversations" })); });
  const drawer = await screen.findByRole("dialog", { name: "Conversations" });
  await act(async () => { fireEvent.click(await within(drawer).findByRole("link", { name: "title one" })); });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(await screen.findByText("answer one")).toBeInTheDocument();
});
