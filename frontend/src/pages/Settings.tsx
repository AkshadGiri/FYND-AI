import { useState } from "react";
import { CheckCircle2, Loader2, LogOut } from "lucide-react";
import { api } from "@/services/api";
import { useAuth } from "@/lib/auth";
import { useAuthConfig } from "@/hooks/useAuthConfig";
import { PageHeader } from "@/components/Layout";
import { Button, Card, Input } from "@/components/ui/primitives";

export default function Settings() {
  const { user, accept, logout } = useAuth();
  const { password_min_length: minLength } = useAuthConfig();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null); setDone(false);
    if (next.length < minLength) return setError(`New password must be at least ${minLength} characters.`);
    if (next !== confirm) return setError("New passwords don't match.");
    if (next === current) return setError("New password must be different from the current one.");
    setBusy(true);
    try {
      accept(await api.changePassword(current, next)); // other sessions are revoked; this one gets a fresh token
      setCurrent(""); setNext(""); setConfirm(""); setDone(true);
    } catch (err) {
      setError((err as Error).message);
    } finally { setBusy(false); }
  }

  async function logoutEverywhere() {
    if (!window.confirm("Sign out of FYND RAG on every device, including this one?")) return;
    try { await api.logoutAll(); } finally { logout(); }
  }

  return (
    <div>
      <PageHeader title="Account" description={user ? `Signed in as ${user.email}` : undefined} />
      <div className="max-w-md space-y-6 p-6">
        <Card className="p-5">
          <h2 className="text-sm font-medium">Change password</h2>
          <p className="mt-1 text-xs text-muted-foreground">Changing your password signs you out on all other devices.</p>
          <form onSubmit={submit} className="mt-4 space-y-3">
            <label className="block space-y-1 text-xs">
              <span className="text-muted-foreground">Current password</span>
              <Input type="password" required value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="text-muted-foreground">New password (at least {minLength} characters)</span>
              <Input type="password" required minLength={minLength} value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="text-muted-foreground">Confirm new password</span>
              <Input type="password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
            </label>
            {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
            {done && <p role="status" className="flex items-center gap-1.5 text-xs text-emerald-300"><CheckCircle2 className="size-3.5" />Password changed. Other sessions were signed out.</p>}
            <Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Update password</Button>
          </form>
        </Card>
        <Card className="p-5">
          <h2 className="text-sm font-medium">Sessions</h2>
          <p className="mt-1 text-xs text-muted-foreground">Lost a device or used a shared computer? Sign out everywhere at once.</p>
          <Button variant="danger" className="mt-4" onClick={logoutEverywhere}><LogOut />Sign out everywhere</Button>
        </Card>
      </div>
    </div>
  );
}
