import { useState } from "react";
import { Link } from "react-router-dom";
import { Search, UserCheck, UserX } from "lucide-react";
import { api } from "@/services/api";
import { useAsync } from "@/hooks/useAsync";
import { useAuth } from "@/lib/auth";
import { PageHeader } from "@/components/Layout";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input } from "@/components/ui/primitives";
import { Skeleton, SkeletonRows } from "@/components/ui/skeleton";
import { fmtMs } from "@/lib/utils";

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "—");

function Tile({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <Card className="p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-2 font-mono text-xl font-semibold sm:text-2xl tabular-nums">{value}</div>
    </Card>
  );
}

export default function Admin() {
  const { user: me } = useAuth();
  const [q, setQ] = useState("");
  const stats = useAsync(api.adminStats, []);
  const users = useAsync(() => api.adminUsers(q), [q]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function toggle(id: string, email: string, is_active: boolean) {
    if (!is_active && !window.confirm(`Disable ${email}? They are signed out at once and can't sign in until you enable the account again.`)) return;
    setBusy(id); setError(null);
    try { await api.adminUpdateUser(id, { is_active }); await Promise.all([users.reload(), stats.reload()]); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(null); }
  }

  const s = stats.data;
  const waiting = stats.error ? "—" : <Skeleton className="h-8 w-16" />;
  return (
    <div>
      <PageHeader title="Admin" description="Every account on this deployment, its activity, documents and chat history." />
      <div className="space-y-6 p-6">
        {(stats.error || error) && <Card role="alert" className="p-4 text-sm text-red-300">{stats.error ?? error}</Card>}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
          <Tile label="Users" value={s ? `${s.active_users}/${s.users}` : waiting} />
          <Tile label="Documents" value={s?.documents ?? waiting} />
          <Tile label="Chunks" value={s?.chunks ?? waiting} />
          <Tile label="Questions" value={s?.questions ?? waiting} />
          <Tile label="Avg retrieval" value={s ? fmtMs(s?.avg_retrieval_latency_ms) : waiting} />
          <Tile label="Avg generation" value={s ? fmtMs(s?.avg_generation_latency_ms) : waiting} />
        </div>
        {s && Object.keys(s.validation_statuses).length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            Answer validation:
            {Object.entries(s.validation_statuses).map(([k, v]) => <Badge key={k}>{k.replace(/_/g, " ")}: {v}</Badge>)}
          </div>
        )}

        <Card>
          <CardHeader className="flex-wrap items-center">
            <CardTitle>Users {users.data && <span className="text-muted-foreground">({users.data.total})</span>}</CardTitle>
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input type="search" className="pl-8" aria-label="Search users by email or name" placeholder="Search email or name" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </CardHeader>
          <CardContent className="relative scrollbar-thin overflow-x-auto">
            {users.data?.items.length ? (
              <table className="w-full min-w-[46rem] text-left text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="py-2 font-medium">User</th><th className="font-medium">Role</th>
                    <th className="text-right font-medium">Docs</th><th className="text-right font-medium">Chats</th>
                    <th className="text-right font-medium">Questions</th><th className="pl-4 font-medium">Last active</th>
                    <th className="font-medium">Joined</th><th><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {users.data.items.map((u) => (
                    <tr key={u.id} className="border-b border-border/60 last:border-0">
                      <td className="py-2.5">
                        <Link to={`/admin/users/${u.id}`} className="font-medium hover:text-primary hover:underline">{u.email}</Link>
                        {u.name && <div className="text-xs text-muted-foreground">{u.name}</div>}
                      </td>
                      <td>
                        <div className="flex gap-1">
                          <Badge tone={u.role === "admin" ? "primary" : "neutral"}>{u.role}</Badge>
                          {!u.is_active && <Badge tone="bad">disabled</Badge>}
                        </div>
                      </td>
                      <td className="text-right font-mono tabular-nums">{u.documents}</td>
                      <td className="text-right font-mono tabular-nums">{u.conversations}</td>
                      <td className="text-right font-mono tabular-nums">{u.questions}</td>
                      <td className="pl-4 text-xs text-muted-foreground">{when(u.last_activity_at ?? u.last_login_at)}</td>
                      <td className="text-xs text-muted-foreground">{new Date(u.created_at).toLocaleDateString()}</td>
                      <td className="text-right">
                        {u.id !== me?.id && (
                          <Button size="sm" variant={u.is_active ? "danger" : "outline"} disabled={busy === u.id} aria-label={`${u.is_active ? "Disable" : "Enable"} ${u.email}`}
                            onClick={() => toggle(u.id, u.email, !u.is_active)}>
                            {u.is_active ? <><UserX />Disable</> : <><UserCheck />Enable</>}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : users.error ? <p role="alert" className="text-sm text-red-300">Couldn't load the users: {users.error}</p>
              : !users.data ? <SkeletonRows label="Loading users" /> : <Empty title="No users match" />}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
