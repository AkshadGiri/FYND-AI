import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Admin from "./Admin";
import Evaluation from "./Evaluation";
import Inspector from "./Inspector";
import { Layout } from "@/components/Layout";
import { confirm as ask } from "@/components/ui/confirm";
import { api } from "@/services/api";
import type { AdminUser } from "@/types/api";

vi.mock("@/components/ui/confirm", () => ({ confirm: vi.fn() }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: { id: "me", email: "me@b.co", role: "admin" }, logout: vi.fn() }) }));
beforeEach(() => { vi.restoreAllMocks(); });

const labelled = () => { for (const el of document.querySelectorAll("input:not([type=file]), select, textarea")) expect(el, el.outerHTML).toHaveAccessibleName(); };

it("Inspector: every field is labelled, numbers can be cleared and are checked on submit", async () => {
  const inspect = vi.spyOn(api, "inspect").mockRejectedValue(new Error("x"));
  render(<Inspector />);
  labelled();
  fireEvent.change(screen.getByLabelText("Query"), { target: { value: "hello" } });
  const k = screen.getByLabelText("Final results");
  fireEvent.change(k, { target: { value: "" } });
  expect(k).toHaveValue(null); // not forced to 0
  await act(async () => { fireEvent.submit(k.closest("form")!); });
  expect(inspect).not.toHaveBeenCalled();
  expect(k).toHaveAccessibleDescription("Enter a whole number from 1 to 20");
  expect(k).toHaveFocus();
  fireEvent.change(k, { target: { value: "7" } });
  await act(async () => { fireEvent.submit(k.closest("form")!); });
  expect(inspect).toHaveBeenCalledWith("hello", "hybrid_rerank", expect.objectContaining({ final_top_k: 7, rrf_k: 60 }));
});

it("Admin: search is labelled, and disabling asks first", async () => {
  const user = { id: "u1", email: "ann@b.co", name: null, role: "user", is_active: true, created_at: "2026-01-01T00:00:00Z", last_login_at: null, documents: 0, conversations: 0, questions: 0, last_activity_at: null } as AdminUser;
  vi.spyOn(api, "adminStats").mockRejectedValue(new Error("no stats"));
  vi.spyOn(api, "adminUsers").mockResolvedValue({ items: [user], total: 1, limit: 100, offset: 0 });
  const update = vi.spyOn(api, "adminUpdateUser").mockResolvedValue(user);
  const confirm = vi.mocked(ask).mockResolvedValue(false);
  render(<MemoryRouter><Admin /></MemoryRouter>);
  const button = await screen.findByRole("button", { name: "Disable ann@b.co" });
  labelled();
  await act(async () => { fireEvent.click(button); });
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "Disable ann@b.co?" }));
  expect(update).not.toHaveBeenCalled();
  confirm.mockResolvedValue(true);
  await act(async () => { fireEvent.click(button); });
  expect(update).toHaveBeenCalledWith("u1", { is_active: false });
});

it("Evaluation: every field is labelled and strategies say whether they are selected", async () => {
  vi.spyOn(api, "runs").mockResolvedValue({ items: [], total: 0, limit: 30, offset: 0 });
  render(<Evaluation />);
  await screen.findByText("No runs yet");
  labelled();
  expect(screen.getByRole("button", { name: "Vector" })).toHaveAttribute("aria-pressed", "true");
});

it("each route sets the page title, and the phone menu closes after navigating", async () => {
  render(<MemoryRouter initialEntries={["/"]}><Routes><Route element={<Layout />}><Route path="*" element="page" /></Route></Routes></MemoryRouter>);
  expect(document.title).toBe("Overview · FYND RAG");
  fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
  const menu = await screen.findByRole("dialog", { name: "Menu" });
  await act(async () => { fireEvent.click(within(menu).getByRole("link", { name: "Documents" })); });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(document.title).toBe("Documents · FYND RAG");
});

it("no text is smaller than 11 px", () => {
  const sources = import.meta.glob("../**/*.tsx", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
  const small = Object.entries(sources).filter(([f]) => !f.includes(".test."))
    .flatMap(([f, src]) => [...src.matchAll(/text-\[(\d+(?:\.\d+)?)px\]/g)].filter((m) => Number(m[1]) < 11).map((m) => `${f}: ${m[0]}`));
  expect(small).toEqual([]);
});
