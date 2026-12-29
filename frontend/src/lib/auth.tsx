import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { api, ApiError, SESSION_EXPIRED, tokenStore } from "@/services/api";
import type { AuthResult, User } from "@/types/api";

/** The free host sleeps when idle and takes up to a minute to answer again. */
const WAKE_LIMIT_MS = 90_000;
const SLOW_MS = 3_000;
const BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 15_000];

type Server = "ok" | "waking" | "unreachable";

interface AuthState {
  user: User | null;
  loading: boolean;
  /** Reachability while restoring a saved session. */
  server: Server;
  /** Try restoring the saved session again after giving up. */
  retry: () => void;
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string, name?: string) => Promise<void>;
  /** Store a fresh token, e.g. after a password change. */
  accept: (r: AuthResult) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(() => !!tokenStore.get());

  const [server, setServer] = useState<Server>("ok");
  const [attempt, setAttempt] = useState(0);

  // Restore the saved session. Only a 401 means the token is bad (api.ts clears it then); network and
  // server errors say nothing about the token, so keep it and retry while the server wakes up.
  useEffect(() => {
    const token = tokenStore.get();
    if (!token) return;
    const ctrl = new AbortController();
    const live = () => !ctrl.signal.aborted && tokenStore.get() === token;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const slow = setTimeout(() => { if (live()) setServer("waking"); }, SLOW_MS);
    const settle = (state: Server) => {
      clearTimeout(slow); clearTimeout(limit); clearTimeout(retryTimer);
      setServer(state); setLoading(false);
    };
    const limit = setTimeout(() => { if (live()) settle("unreachable"); ctrl.abort(); }, WAKE_LIMIT_MS);

    const load = (n: number) => {
      api.me(ctrl.signal).then(
        (u) => { if (live()) { setUser(u); settle("ok"); } },
        (e: unknown) => {
          if (ctrl.signal.aborted) return;
          if (!live() || (e instanceof ApiError && e.status === 401)) return settle("ok");
          setServer("waking");
          retryTimer = setTimeout(() => { if (live()) load(n + 1); }, BACKOFF_MS[Math.min(n, BACKOFF_MS.length - 1)]);
        },
      );
    };
    load(0);
    return () => { ctrl.abort(); clearTimeout(slow); clearTimeout(limit); clearTimeout(retryTimer); };
  }, [attempt]);

  const retry = useCallback(() => { setServer("waking"); setLoading(true); setAttempt((n) => n + 1); }, []);

  useEffect(() => {
    const expire = () => setUser(null);
    window.addEventListener(SESSION_EXPIRED, expire);
    return () => window.removeEventListener(SESSION_EXPIRED, expire);
  }, []);

  const accept = useCallback((r: AuthResult) => { tokenStore.set(r.token); setUser(r.user); setServer("ok"); setLoading(false); }, []);
  const value = useMemo<AuthState>(() => ({
    user, loading, server, retry, accept,
    login: async (email, password) => accept(await api.login(email, password)),
    signup: async (email, password, name) => accept(await api.signup(email, password, name)),
    logout: () => { tokenStore.clear(); setUser(null); setServer("ok"); setLoading(false); },
  }), [user, loading, server, retry, accept]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

function Splash({ waking }: { waking: boolean }) {
  return (
    <div role="status" className="grid h-full place-items-center p-6 text-center text-muted-foreground">
      <div className="space-y-3">
        <Loader2 className="mx-auto size-5 animate-spin" />
        {waking && <p className="text-sm">Server is waking up. This can take about a minute; you are still signed in.</p>}
      </div>
    </div>
  );
}

function Unreachable({ retry, logout }: { retry: () => void; logout: () => void }) {
  return (
    <div role="alert" className="grid h-full place-items-center p-6 text-center">
      <div>
        <h1 className="text-lg font-semibold">Can't reach the server</h1>
        <p className="mt-2 text-sm text-muted-foreground">You are still signed in. Check your connection and try again.</p>
        <div className="mt-5 flex justify-center gap-2">
          <Button onClick={retry}>Try again</Button>
          <Button variant="outline" onClick={logout}>Sign out</Button>
        </div>
      </div>
    </div>
  );
}

/** Route guard: signed-in users only; admin-only routes also need role=admin. */
export function RequireAuth({ admin = false }: { admin?: boolean }) {
  const { user, loading, server, retry, logout } = useAuth();
  const location = useLocation();
  if (loading) return <Splash waking={server === "waking"} />;
  if (!user && server === "unreachable") return <Unreachable retry={retry} logout={logout} />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (admin && user.role !== "admin") return <Navigate to="/" replace />;
  return <Outlet />;
}
