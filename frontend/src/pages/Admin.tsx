import { useState } from "react";
import { Link } from "react-router-dom";
import { Search, UserCheck, UserX } from "lucide-react";
import { api } from "@/services/api";
import { useAsync } from "@/hooks/useAsync";
import { useAuth } from "@/lib/auth";
import { PageHeader } from "@/components/Layout";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input } from "@/components/ui/primitives";
import { fmtMs } from "@/lib/utils";

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "—");

function Tile({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <Card className="p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-2 font-mono text-2xl font-semibold tabular-nums">{value}</div>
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

  async function toggle(id: string, is_active: boolean) {
    setBusy(id); setError(null);
    try { await api.adminUpdateUser(id, { is_active }); await Promise.all([users.reload(), stats.reload()]); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(null); }
  }

  const s = stats.data;
  return (
    <div>
      <PageHeader title="Admin" description="Every account on this deployment, its activity, documents and chat history." />
      <div className="space-y-6 p-6">
        {(stats.error || error) && <Card className="p-4 text-sm text-red-300">{stats.error ?? error}</Card>}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
          <Tile label="Users" value={s ? `${s.active_users}/${s.users}` : "—"} />
          <Tile label="Documents" value={s?.documents ?? "—"} />
          <Tile label="Chunks" value={s?.chunks ?? "—"} />
          <Tile label="Questions" value={s?.questions ?? "—"} />
          <Tile label="Avg retrieval" value={fmtMs(s?.avg_retrieval_latency_ms)} />
          <Tile label="Avg generation" value={fmtMs(s?.avg_generation_latency_ms)} />
        </div>
        {s && Object.keys(s.validation_statuses).length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            Answer validation:
            {Object.entries(s.validation_statuses).map(([k, v]) => <Badge key={k}>{k.replace(/_/g, " ")}: {v}</Badge>)}
          </div>
        )}

        <Card>
          <CardHeader className="items-center">
            <CardTitle>Users {users.data && <span className="text-muted-foreground">({users.data.total})</span>}</CardTitle>
            <div className="relative w-64">
              <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input className="pl-8" placeholder="Search email or name" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {users.data?.items.length ? (
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="py-2 font-medium">User</th><th className="font-medium">Role</th>
                    <th className="text-right font-medium">Docs</th><th className="text-right font-medium">Chats</th>
                    <th className="text-right font-medium">Questions</th><th className="pl-4 font-medium">Last active</th>
                    <th className="font-medium">Joined</th><th />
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
                          <Button size="sm" variant={u.is_active ? "danger" : "outline"} disabled={busy === u.id}
                            onClick={() => toggle(u.id, !u.is_active)}>
                            {u.is_active ? <><UserX />Disable</> : <><UserCheck />Enable</>}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <Empty title={users.loading ? "Loading…" : "No users match"} />}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
