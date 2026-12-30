import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Loader2, ShieldAlert } from "lucide-react";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useAuth } from "@/lib/auth";
import { useAuthConfig } from "@/hooks/useAuthConfig";
import { Logo } from "@/components/Layout";
import { Button, Card, Input } from "@/components/ui/primitives";

export default function Login() {
  const { user, login, signup } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/";
  const [mode, setMode] = useState<"login" | "signup">("login");
  const signingUp = mode === "signup";
  usePageTitle(signingUp ? "Create account" : "Sign in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { allow_signup: allowSignup, password_min_length: minLength } = useAuthConfig();

  if (user) return <Navigate to={from} replace />;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      if (mode === "login") await login(email, password);
      else await signup(email, password, name || undefined);
      navigate(from, { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally { setBusy(false); }
  }

  return (
    <div className="grid min-h-full place-items-center p-6">
      <div className="w-full max-w-sm space-y-6">
        <Logo />
        <Card className="p-6">
          <h1 className="text-base font-semibold">{signingUp ? "Create your account" : "Sign in"}</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            {signingUp ? "Your documents and chats are private to your account." : "Welcome back. Sign in to your workspace."}
          </p>
          <form onSubmit={submit} className="mt-5 space-y-3">
            {signingUp && (
              <label className="block space-y-1 text-xs">
                <span className="text-muted-foreground">Name (optional)</span>
                <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={120} />
              </label>
            )}
            <label className="block space-y-1 text-xs">
              <span className="text-muted-foreground">Email</span>
              <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="text-muted-foreground">Password{signingUp && ` (at least ${minLength} characters)`}</span>
              <Input type="password" required minLength={signingUp ? minLength : undefined} value={password}
                onChange={(e) => setPassword(e.target.value)} autoComplete={signingUp ? "new-password" : "current-password"} />
            </label>
            {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
            {signingUp && (
              <p className="flex gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />
                Administrators of this deployment can see your account, uploaded documents and chat history. Don't upload anything you wouldn't share with them.
              </p>
            )}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}{signingUp ? "Create account" : "Sign in"}
            </Button>
          </form>
          {allowSignup && (
            <p className="mt-4 text-center text-xs text-muted-foreground">
              {signingUp ? "Already have an account?" : "New here?"}{" "}
              <button type="button" className="text-primary hover:underline" onClick={() => { setMode(signingUp ? "login" : "signup"); setError(null); }}>
                {signingUp ? "Sign in" : "Create an account"}
              </button>
            </p>
          )}
        </Card>
        <p className="text-center text-[11px] text-muted-foreground">The free server sleeps when idle, so the first request can take up to a minute.</p>
      </div>
    </div>
  );
}
