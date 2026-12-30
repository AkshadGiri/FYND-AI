import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Documents from "./Documents";
import { api, ApiError } from "@/services/api";
import type { DocumentOut } from "@/types/api";

vi.mock("@/components/ui/confirm", () => ({ confirm: vi.fn(async () => true) }));
const renderPage = (at = "/documents") => render(<MemoryRouter initialEntries={[at]}><Documents /></MemoryRouter>);

const doc: DocumentOut = { id: "d1", filename: "guide.md", file_type: "md", file_hash: "abc", file_size: 10, ingestion_status: "indexed", ingestion_error: null,
  total_chunks: 1, total_pages: null, metadata: {}, created_at: "2026-01-01T00:00:00Z", updated_at: "" };
const limits = { max_upload_mb: 1, allowed_types: ["pdf", "docx", "txt", "md"], documents_used: 1, max_documents: 25, bytes_used: 1024, max_bytes: 20 * 1048576 };
const file = (name: string, size = 3) => { const f = new File(["abc"], name); Object.defineProperty(f, "size", { value: size }); return f; };
const choose = (c: HTMLElement, ...files: File[]) => act(async () => { fireEvent.change(c.querySelector("input[type=file]")!, { target: { files } }); });

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(api, "documents").mockResolvedValue({ items: [doc], total: 1, limit: 100, offset: 0 });
  vi.spyOn(api, "limits").mockResolvedValue(limits);
});

it("lists one result per file, with the reason", async () => {
  const upload = vi.spyOn(api, "upload").mockImplementation(async (f) => {
    if (f.name === "dup.txt") throw new ApiError("Duplicate document: identical content already uploaded as 'guide.md'", 409);
    if (f.name === "bad.exe") throw new ApiError("Unsupported file type '.exe'", 400);
    return { document: doc };
  });
  const { container } = renderPage();
  await screen.findByText(/up to 1 MB/);
  await choose(container, file("ok.txt"), file("dup.txt"), file("bad.exe"), file("huge.pdf", 5 * 1048576));
  const rows = within(screen.getByRole("list", { name: "Upload results" })).getAllByRole("listitem").map((r) => r.textContent);
  expect(rows[0]).toMatch(/ok\.txt.*Uploaded/);
  expect(rows[1]).toMatch(/dup\.txt.*DuplicateIdentical content.*guide\.md/);
  expect(rows[2]).toMatch(/bad\.exe.*Rejected.*Unsupported/);
  expect(rows[3]).toMatch(/huge\.pdf.*Rejected.*1 MB/);
  expect(upload).toHaveBeenCalledTimes(3); // the oversized file is never sent
});

it("shows the allowed types, size limit and remaining space", async () => {
  renderPage();
  expect(await screen.findByText(/PDF, DOCX, TXT, MD up to 1 MB/)).toBeInTheDocument();
  expect(screen.getByText("1 of 25")).toBeInTheDocument();
});

it("disables Upload while uploading", async () => {
  let done = () => {};
  vi.spyOn(api, "upload").mockImplementation(() => new Promise((r) => { done = () => r({ document: doc }); }));
  const { container } = renderPage();
  await choose(container, file("a.txt"));
  expect(screen.getByRole("button", { name: /Uploading/ })).toBeDisabled();
  await act(async () => done());
  expect(screen.getByRole("button", { name: "Upload" })).toBeEnabled();
});

it.each([["View guide.md", "document"], ["Reindex guide.md", "reindex"], ["Delete guide.md", "deleteDocument"]] as const)("%s shows its error and cannot be clicked twice", async (name, method) => {
  let fail = () => {};
  vi.spyOn(api, method).mockImplementation(() => new Promise((_, rej) => { fail = () => rej(new ApiError("server said no", 409)); }) as never);
  renderPage();
  const button = await screen.findByRole("button", { name });
  await act(async () => { fireEvent.click(button); });
  expect(button).toBeDisabled();
  await act(async () => fail());
  expect(screen.getByRole("alert")).toHaveTextContent(/guide\.md.*server said no/);
  await waitFor(() => expect(screen.getByRole("button", { name })).toBeEnabled());
});

it("has no command-line instructions in the empty state", async () => {
  vi.mocked(api.documents).mockResolvedValue({ items: [], total: 0, limit: 100, offset: 0 });
  renderPage();
  expect(await screen.findByText("No documents yet")).toBeInTheDocument();
  expect(screen.queryByText(/app\.cli/)).not.toBeInTheDocument();
});

it("filters by name and says how many match", async () => {
  vi.mocked(api.documents).mockResolvedValue({ items: [doc, { ...doc, id: "d2", filename: "Report.pdf", file_type: "pdf", ingestion_status: "failed" }], total: 2, limit: 200, offset: 0 });
  renderPage();
  expect(await screen.findByText("Report.pdf")).toBeInTheDocument();
  expect(within(screen.getByRole("table")).getByText("Failed")).toBeInTheDocument(); // not "Validation failed"
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "report" } });
  expect(screen.queryByText("guide.md")).not.toBeInTheDocument();
  expect(screen.getByText("1 of 2")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Filter by status"), { target: { value: "indexed" } });
  fireEvent.click(screen.getByRole("button", { name: "clear the filters" }));
  expect(screen.getByText("guide.md")).toBeInTheDocument();
});

it("opens the document named in the URL", async () => {
  vi.spyOn(api, "document").mockResolvedValue({ ...doc, chunks: [{ id: "c", chunk_index: 0, content: "the passage", page_number: null, token_count: 2, metadata: {} }] });
  renderPage("/documents?open=d1");
  const sheet = await screen.findByRole("dialog", { name: "guide.md" });
  expect(within(sheet).getByText("the passage")).toBeInTheDocument();
  expect(within(sheet).getByRole("link", { name: "Ask about this document" })).toHaveAttribute("href", "/chat");
});
