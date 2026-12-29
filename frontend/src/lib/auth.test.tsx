import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider, RequireAuth, useAuth } from "./auth";
import { api, tokenStore } from "@/services/api";

const user = { id: "u", email: "a@b.co", name: null, role: "user", is_active: true, created_at: "", last_login_at: null };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn<typeof fetch>();
let auth: ReturnType<typeof useAuth>;
const Home = () => { auth = useAuth(); return <p>home</p>; };
const LoginPage = () => { auth = useAuth(); return <p>login page</p>; };

const mount = (path = "/") => render(
  <MemoryRouter initialEntries={[path]}><AuthProvider><Routes>
    <Route path="login" element={<LoginPage />} />
    <Route element={<RequireAuth />}><Route index element={<Home />} /></Route>
  </Routes></AuthProvider></MemoryRouter>);
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => { vi.useFakeTimers(); fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); tokenStore.set("tok"); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

it("401 clears the token and goes to sign in", async () => {
  fetchMock.mockResolvedValue(json(401, { error: { message: "expired" } }));
  mount(); await tick(0);
  expect(screen.getByText("login page")).toBeInTheDocument();
  expect(tokenStore.get()).toBeNull();
});

it.each([["network error", () => Promise.reject(new TypeError("Failed to fetch"))], ["502", () => Promise.resolve(json(502, {}))]])(
  "%s keeps the token, says the server is waking up, and recovers", async (_n, fail) => {
    fetchMock.mockImplementationOnce(fail).mockImplementationOnce(fail).mockImplementation(async () => json(200, user));
    mount(); await tick(0);
    expect(screen.getByText(/Server is waking up/)).toBeInTheDocument();
    expect(tokenStore.get()).toBe("tok");
    await tick(10_000);
    expect(screen.getByText("home")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

it("says the server is waking up while the first request hangs", async () => {
  fetchMock.mockImplementation(() => new Promise(() => {}));
  mount(); await tick(4000);
  expect(screen.getByText(/Server is waking up/)).toBeInTheDocument();
});

it("backs off, gives up after 90 seconds with the token kept, and can try again", async () => {
  fetchMock.mockImplementation(async () => json(503, {}));
  mount(); await tick(89_000);
  expect(screen.getByText(/Server is waking up/)).toBeInTheDocument();
  await tick(2000);
  const n = fetchMock.mock.calls.length;
  expect(n).toBeGreaterThan(4); expect(n).toBeLessThan(15);
  await tick(60_000);
  expect(fetchMock).toHaveBeenCalledTimes(n);
  expect(tokenStore.get()).toBe("tok");
  fetchMock.mockImplementation(async () => json(200, user));
  await act(async () => { screen.getByRole("button", { name: /Try again/ }).click(); });
  await tick(0);
  expect(screen.getByText("home")).toBeInTheDocument();
});

it("a late 401 for a replaced token does not sign out the new session", async () => {
  fetchMock.mockImplementation(async () => json(200, user));
  mount(); await tick(0);
  let answer!: (r: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
  const stale = api.stats().catch(() => {});
  act(() => auth.accept({ token: "fresh", user: user as never }));
  await act(async () => { answer(json(401, {})); await stale; });
  expect(tokenStore.get()).toBe("fresh");
  expect(screen.getByText("home")).toBeInTheDocument();
});
