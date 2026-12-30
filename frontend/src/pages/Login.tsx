import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Loader2, ShieldAlert } from "lucide-react";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useAuth } from "@/lib/auth";
import { useAuthConfig } from "@/hooks/useAuthConfig";
import { EvidenceFigure, Logo } from "@/components/Brand";
import { Button, Input } from "@/components/ui/primitives";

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
    <main className="grid min-h-full lg:grid-cols-[1.1fr_1fr]">
      <section className="hidden flex-col justify-between gap-10 border-r border-border bg-sidebar p-12 lg:flex">
        <Logo />
        <div>
          <EvidenceFigure className="w-full max-w-xl" />
          <p className="mt-10 max-w-[16ch] text-[clamp(2rem,3.4vw,3rem)] font-semibold leading-[1.05] tracking-[-0.035em]">Find the Evidence. Trust the Answer.</p>
          <p className="mt-5 max-w-[52ch] leading-relaxed text-muted-foreground">Ask questions of your own documents. Every answer links to the passage it came from, and each citation is checked against its source.</p>
        </div>
        <p className="text-sm text-muted-foreground">PDF, Word, text and Markdown</p>
      </section>
      <div className="mx-auto flex w-full max-w-sm flex-col justify-center gap-8 px-6 py-10">
        <div className="lg:hidden"><Logo /></div>
        <div>
          <h1 className="text-page">{signingUp ? "Create your account" : "Sign in"}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {signingUp ? "Your documents and chats are private to your account." : "Welcome back. Sign in to your workspace."}
          </p>
          <form onSubmit={submit} className="mt-6 space-y-4">
            {signingUp && (
              <label className="block space-y-1.5 text-sm">
                <span className="text-muted-foreground">Name (optional)</span>
                <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={120} />
              </label>
            )}
            <label className="block space-y-1.5 text-sm">
              <span className="text-muted-foreground">Email</span>
              <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus />
            </label>
            <label className="block space-y-1.5 text-sm">
              <span className="text-muted-foreground">Password{signingUp && ` (at least ${minLength} characters)`}</span>
              <Input type="password" required minLength={signingUp ? minLength : undefined} value={password}
                onChange={(e) => setPassword(e.target.value)} autoComplete={signingUp ? "new-password" : "current-password"} />
            </label>
            {error && <p role="alert" className="text-sm text-bad">{error}</p>}
            {signingUp && (
              <p className="flex gap-2 rounded-md border border-warn/30 bg-warn/10 p-2.5 text-meta text-warn">
                <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />
                Administrators of this deployment can see your account, uploaded documents and chat history. Don't upload anything you wouldn't share with them.
              </p>
            )}
            <Button type="submit" className="h-10 w-full" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}{signingUp ? "Create account" : "Sign in"}
            </Button>
          </form>
          {allowSignup && (
            <p className="mt-4 text-center text-sm text-muted-foreground">
              {signingUp ? "Already have an account?" : "New here?"}{" "}
              <button type="button" className="text-primary hover:underline" onClick={() => { setMode(signingUp ? "login" : "signup"); setError(null); }}>
                {signingUp ? "Sign in" : "Create an account"}
              </button>
            </p>
          )}
        </div>
        <p className="text-center text-meta text-muted-foreground">The free server sleeps when idle, so the first request can take up to a minute.</p>
      </div>
    </main>
  );
}
