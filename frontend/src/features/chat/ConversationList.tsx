import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button, Input } from "@/components/ui/primitives";
import { confirm } from "@/components/ui/confirm";
import { SkeletonRows } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { api } from "@/services/api";
import type { ConversationOut } from "@/types/api";

/** Chat history, shared by the sidebar and the drawer. `version` changes when the newest page should be fetched again. */
export function useConversations(version: number) {
  const [items, setItems] = useState<ConversationOut[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const page = await api.history();
      const fresh = new Set(page.items.map((c) => c.id));
      setItems((old) => [...page.items, ...(old ?? []).filter((c) => !fresh.has(c.id))]);
      setTotal(page.total); setError(null);
    } catch (e) { setError(`Couldn't load your conversations: ${(e as Error).message}`); }
  }, []);
  useEffect(() => { refresh(); }, [refresh, version]);
  return { items, setItems, total, setTotal, error, setError };
}

export function ConversationList({ list, current, onNew, onDeleted, onPick }: {
  list: ReturnType<typeof useConversations>; current: string | null; onNew: () => void; onDeleted: (id: string) => void; onPick?: () => void;
}) {
  const { items, setItems, total, setTotal, error, setError } = list;
  const [busy, setBusy] = useState<string | null>(null); // a conversation id, or "older"
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);
  const refocus = useRef<string | null>(null); // return focus to the row whose title was edited

  async function run(key: string, failed: string, action: () => Promise<void>) {
    if (busy) return;
    setBusy(key); setError(null);
    try { await action(); }
    catch (e) { setError(`${failed}: ${(e as Error).message}`); }
    finally { setBusy(null); }
  }

  const loadOlder = () => run("older", "Couldn't load older conversations", async () => {
    const page = await api.history(items!.length);
    setItems((old) => { const have = new Set(old!.map((c) => c.id)); return [...old!, ...page.items.filter((c) => !have.has(c.id))]; });
    setTotal(page.total);
  });

  function rename(e: React.FormEvent) {
    e.preventDefault();
    const { id, title } = editing!;
    const wanted = title.trim();
    if (!wanted) return;
    run(id, "Couldn't rename the conversation", async () => {
      const saved = await api.renameConversation(id, wanted);
      setItems((old) => old!.map((c) => (c.id === id ? { ...c, title: saved.title } : c)));
      stopEditing();
    });
  }
  function stopEditing() { refocus.current = editing!.id; setEditing(null); }

  const remove = async (c: ConversationOut) => {
    if (!await confirm({ title: `Delete "${c.title ?? "Untitled"}"?`, body: "Its questions and answers can't be recovered.", action: "Delete conversation" })) return;
    run(c.id, "Couldn't delete the conversation", async () => {
      await api.deleteConversation(c.id);
      setItems((old) => old!.filter((x) => x.id !== c.id));
      setTotal((n) => n - 1);
      onDeleted(c.id);
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="p-3"><Button variant="outline" className="w-full" onClick={onNew}><Plus />New conversation</Button></div>
      {error && <p role="alert" className="px-4 pb-2 text-sm text-bad">{error}</p>}
      <div className="scrollbar-thin flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
        {!items && !error && <SkeletonRows label="Loading conversations" className="h-7" />}
        {items?.map((c) => editing?.id === c.id ? (
          <form key={c.id} onSubmit={rename} className="flex items-center gap-0.5">
            <Input autoFocus required maxLength={120} aria-label="Conversation title" value={editing.title} className="h-8 px-2 text-xs"
              onChange={(e) => setEditing({ id: c.id, title: e.target.value })} onKeyDown={(e) => { if (e.key === "Escape") stopEditing(); }} />
            <Button type="submit" size="icon" variant="ghost" aria-label="Save title" disabled={busy === c.id}>{busy === c.id ? <Loader2 className="animate-spin" /> : <Check />}</Button>
            <Button type="button" size="icon" variant="ghost" aria-label="Cancel renaming" onClick={stopEditing}><X /></Button>
          </form>
        ) : (
          <div key={c.id} className={cn("group flex items-center rounded-md transition-colors", c.id === current ? "bg-elevated text-foreground" : "text-muted-foreground hover:bg-elevated/70 hover:text-foreground")}>
            <Link to={`/chat/${c.id}`} onClick={onPick} title={c.title ?? undefined} aria-current={c.id === current ? "page" : undefined}
              className="min-w-0 flex-1 truncate rounded-md px-3 py-2 text-sm">{c.title ?? "Untitled"}</Link>
            <div className={cn("flex shrink-0", c.id !== current && busy !== c.id && "lg:sr-only lg:group-focus-within:not-sr-only lg:group-focus-within:flex lg:group-hover:not-sr-only lg:group-hover:flex")}>
              <Button size="icon" variant="ghost" className="size-7 [&_svg]:size-3.5" title="Rename" aria-label={`Rename ${c.title ?? "Untitled"}`} disabled={!!busy} autoFocus={refocus.current === c.id}
                onClick={() => { refocus.current = null; setEditing({ id: c.id, title: c.title ?? "" }); }}><Pencil /></Button>
              <Button size="icon" variant="ghost" className="size-7 [&_svg]:size-3.5" title="Delete" aria-label={`Delete ${c.title ?? "Untitled"}`} disabled={!!busy} onClick={() => remove(c)}>
                {busy === c.id ? <Loader2 className="animate-spin" /> : <Trash2 />}</Button>
            </div>
          </div>
        ))}
        {items && items.length < total && (
          <Button variant="ghost" size="sm" className="w-full" disabled={!!busy} onClick={loadOlder}>{busy === "older" && <Loader2 className="animate-spin" />}Load older</Button>
        )}
      </div>
    </div>
  );
}
