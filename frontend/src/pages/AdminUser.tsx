import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Bot, ChevronDown, ChevronRight, FileText, Trash2, User as UserIcon } from "lucide-react";
import { api } from "@/services/api";
import { useAsync } from "@/hooks/useAsync";
import { PageBody, PageHeader } from "@/components/Layout";
import { StatusBadge } from "@/components/StatusBadge";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty } from "@/components/ui/primitives";
import { confirm } from "@/components/ui/confirm";
import { SkeletonRows } from "@/components/ui/skeleton";
import { AnswerView } from "@/features/chat/AnswerView";
import { SourcePreview } from "@/features/chat/SourcePreview";
import { cn, fmtBytes } from "@/lib/utils";
import type { Citation, ConversationOut } from "@/types/api";

function Conversation({ c }: { c: ConversationOut }) {
  const [open, setOpen] = useState(false);
  const [cite, setCite] = useState<Citation | null>(null);
  const questions = c.messages.filter((m) => m.role === "user").length;
  return (
    <div className="rounded-md border border-border">
      <button aria-expanded={open} className="flex w-full flex-wrap items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-muted/50" onClick={() => setOpen(!open)}>
        {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        <span className="min-w-0 flex-1 truncate font-medium">{c.title ?? "Untitled conversation"}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{questions} question{questions === 1 ? "" : "s"} · {new Date(c.created_at).toLocaleString()}</span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-border p-3">
          {c.messages.map((m) => (
            <div key={m.id} className="flex gap-2.5 text-sm">
              <div className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full", m.role === "user" ? "bg-muted" : "bg-primary/15 text-primary")}>
                {m.role === "user" ? <UserIcon className="size-3.5" /> : <Bot className="size-3.5" />}
              </div>
              <div className="min-w-0 flex-1">
                {m.role === "user" ? <div className="whitespace-pre-wrap break-words">{m.content}</div>
                  : <AnswerView text={m.content} citations={m.citations} validation={m.validation} onCite={setCite} className="text-sm" />}
                {m.role === "assistant" && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <StatusBadge status={m.validation_status} />
                    {m.citations.map((ct) => <Badge key={ct.id}>[{ct.id}] {ct.document_name}{ct.page_number ? ` p.${ct.page_number}` : ""}</Badge>)}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <SourcePreview citation={cite} onClose={() => setCite(null)} />
    </div>
  );
}

export default function AdminUser() {
  const { id = "" } = useParams();
  const user = useAsync(() => api.adminUser(id), [id]);
  const docs = useAsync(() => api.userDocuments(id), [id]);
  const chats = useAsync(() => api.userHistory(id), [id]);
  const u = user.data;
  const [error, setError] = useState<string | null>(null);

  async function remove(docId: string, name: string) {
    if (!await confirm({ title: `Delete ${name}?`, body: "It is removed from this user's library and can't be recovered.", action: "Delete document" })) return;
    setError(null);
    try { await api.deleteDocument(docId); await Promise.all([docs.reload(), user.reload()]); }
    catch (e) { setError(`Couldn't delete ${name}: ${(e as Error).message}`); }
  }

  return (
    <div>
      <PageHeader title={u?.email ?? "User"} description={u ? `${u.name ?? "No name"} · joined ${new Date(u.created_at).toLocaleDateString()} · last sign-in ${u.last_login_at ? new Date(u.last_login_at).toLocaleString() : "never"}` : undefined}
        actions={<Button variant="outline" size="sm" asChild><Link to="/admin"><ArrowLeft />All users</Link></Button>} />
      <PageBody>
        {(user.error || error) && <Card role="alert" className="p-4 text-sm text-bad">{user.error ?? error}</Card>}
        {u && (
          <div className="flex flex-wrap gap-1.5">
            <Badge tone={u.role === "admin" ? "primary" : "neutral"}>{u.role}</Badge>
            <Badge tone={u.is_active ? "good" : "bad"}>{u.is_active ? "active" : "disabled"}</Badge>
            <Badge>{u.documents} documents</Badge><Badge>{u.conversations} conversations</Badge><Badge>{u.questions} questions</Badge>
          </div>
        )}
        <div className="grid gap-4 xl:grid-cols-5">
          <Card className="xl:col-span-2">
            <CardHeader><CardTitle>Documents</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {docs.data?.items.length ? docs.data.items.map((d) => (
                <div key={d.id} className="flex items-center gap-2.5 rounded-md border border-border px-3 py-2 text-sm">
                  <FileText className="size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{d.filename}</div>
                    <div className="text-xs text-muted-foreground">{fmtBytes(d.file_size)} · {d.total_chunks} chunks · {new Date(d.created_at).toLocaleDateString()}</div>
                  </div>
                  <StatusBadge job status={d.ingestion_status} />
                  <Button size="icon" variant="ghost" aria-label={`Delete ${d.filename}`} onClick={() => remove(d.id, d.filename)}><Trash2 /></Button>
                </div>
              )) : docs.loading ? <SkeletonRows label="Loading documents" className="h-14" /> : <Empty title="No documents uploaded" />}
            </CardContent>
          </Card>
          <Card className="xl:col-span-3">
            <CardHeader><CardTitle>Chat history</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {chats.data?.items.length ? chats.data.items.map((c) => <Conversation key={c.id} c={c} />)
                : chats.loading ? <SkeletonRows label="Loading conversations" className="h-11" /> : <Empty title="No conversations yet" />}
            </CardContent>
          </Card>
        </div>
      </PageBody>
    </div>
  );
}
