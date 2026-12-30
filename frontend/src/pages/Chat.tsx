import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { History, RotateCw } from "lucide-react";
import { api, streamChat } from "@/services/api";
import { Button, ErrorNote } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { ChatMessage, running, type Turn } from "@/features/chat/ChatMessage";
import { ChatWelcome } from "@/features/chat/ChatWelcome";
import { Composer } from "@/features/chat/Composer";
import { ConversationList, useConversations } from "@/features/chat/ConversationList";
import type { Scope } from "@/features/chat/DocumentPicker";
import { EvidencePanel, SourcePreview } from "@/features/chat/SourcePreview";
import { InspectorPanel } from "@/features/inspector/InspectorPanel";
import { useAsync } from "@/hooks/useAsync";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { cn, plural } from "@/lib/utils";
import type { Citation, Mode, RetrievalTrace } from "@/types/api";

export default function Chat() {
  const { id: urlId = null } = useParams();
  const navigate = useNavigate();
  const [historyVersion, setHistoryVersion] = useState(0);
  const conversations = useConversations(historyVersion);
  const [drawer, setDrawer] = useState(false);
  const [scope, setScope] = useState<Scope>((useLocation().state as { scope?: Scope } | null)?.scope ?? []) // "Ask about this document" arrives with one;
  const [convId, setConvId] = useState<string | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<Mode>("hybrid_rerank");
  const [busy, setBusy] = useState(false);
  const [cite, setCite] = useState<{ c: Citation; siblings: Citation[] } | null>(null);
  const wide = useMediaQuery("(min-width: 1280px)"); // room for the evidence beside the answer
  const limits = useAsync(() => api.limits(), []);
  const input = useRef<HTMLTextAreaElement>(null);
  const follow = useRef(true);
  const [inspect, setInspect] = useState<RetrievalTrace | null>(null);
  const abort = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [empty, setEmpty] = useState(false); // an existing conversation without any saved answer
  const shown = useRef<string | null>(null); // the conversation on screen; the URL follows it or tells it to change
  const wanted = useRef(0); // bumped on every navigation, so a slower earlier load can't win
  const nextId = useRef(0);
  const newId = () => `t${nextId.current++}`;

  // Block body on purpose: scrollIntoView returns a Promise in newer browsers, and React would call it as cleanup.
  // It follows the answer only while the reader is at the end, so scrolling up to read is not undone.
  useEffect(() => { if (follow.current) bottom.current?.scrollIntoView({ block: "end" }); }, [turns]);
  useEffect(() => { return () => { abort.current?.abort(); }; }, []);
  // Links, Back, Forward and a refresh change the URL first. A new conversation's own id is already `shown`.
  useEffect(() => {
    if (urlId === shown.current) return;
    if (urlId) openConversation(urlId); else leave();
  }, [urlId]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Leave the current conversation and empty the page. Its stream ends and any later events are ignored. */
  function leave() {
    abort.current?.abort();
    abort.current = null;
    shown.current = null;
    follow.current = true;
    setCite(null); setBusy(false); setLoadError(null); setLoading(false); setEmpty(false); setConvId(null); setTurns([]);
    return ++wanted.current;
  }

  function newConversation(replace = false) {
    leave();
    if (urlId) navigate("/chat", { replace });
  }

  async function openConversation(id: string) {
    const ticket = leave();
    shown.current = id;
    setLoading(true);
    let page;
    try { page = await api.conversation(id); }
    catch (e) { if (ticket === wanted.current) { setLoading(false); setLoadError(`Couldn't open that conversation: ${(e as Error).message}`); } return; }
    if (ticket !== wanted.current) return;
    const msgs = page.items[0]?.messages ?? [];
    const t: Turn[] = [];
    for (let i = 0; i < msgs.length; i++) {
      if (msgs[i].role !== "user") continue;
      const a = msgs[i + 1]?.role === "assistant" ? msgs[i + 1] : undefined;
      t.push({ id: newId(), question: msgs[i].content, answer: a?.content ?? "", status: a ? a.validation_status ?? "" : "stopped", citations: a?.citations ?? [],
        validation: a?.validation ?? null, warning: (a?.validation?.warning as string) ?? null, trace: a?.trace ?? null,
        timings: { retrieval_total: a?.retrieval_latency_ms ?? 0, llm_generation: a?.generation_latency_ms ?? 0 }, mode: a?.validation?.generation_mode });
    }
    setConvId(id); setTurns(t); setLoading(false); setEmpty(!t.length);
  }

  const patchTurn = (id: string, fn: (t: Turn) => Turn) => setTurns((ts) => ts.map((t) => (t.id === id ? fn(t) : t)));

  function send() {
    const question = q.trim();
    if (!question || busy || loading) return;
    setQ("");
    ask(question);
  }

  function stop() {
    abort.current?.abort();
    abort.current = null;
    setBusy(false);
    setTurns((ts) => ts.map((t) => (running(t) ? { ...t, status: "stopped" } : t)));
  }

  const deleted = (id: string) => { if (id === shown.current) newConversation(true); };

  /** Ask a question; `replaces` is the stopped or failed turn being retried. */
  async function ask(question: string, replaces?: string) {
    wanted.current++; // a conversation still loading must not replace this turn
    const id = newId();
    follow.current = true;
    const ctrl = new AbortController();
    abort.current = ctrl;
    // Events already in flight when the stream is aborted are dropped.
    const patch = (fn: (t: Turn) => Turn) => { if (!ctrl.signal.aborted) patchTurn(id, fn); };
    setBusy(true); setLoadError(null); setEmpty(false);
    setTurns((ts) => [...ts.filter((t) => t.id !== replaces), { id, question, answer: "", status: "streaming", citations: [], validation: null, warning: null, trace: null, timings: {} }]);
    try {
      await streamChat({ query: question, mode, conversation_id: convId, ...(scope.length ? { document_ids: scope.map((d) => d.id) } : {}) }, {
        onMeta: (m) => {
          if (ctrl.signal.aborted) return;
          setConvId(m.conversation_id);
          shown.current = m.conversation_id; // set before the URL changes, so the running answer is left alone
          if (m.conversation_id !== urlId) navigate(`/chat/${m.conversation_id}`, { replace: true });
        },
        onRetrieval: (trace) => patch((t) => ({ ...t, trace })),
        onSources: (citations) => patch((t) => ({ ...t, citations })),
        onToken: (d) => patch((t) => ({ ...t, answer: t.answer + d })),
        onValidating: () => patch((t) => ({ ...t, status: "validating" })),
        onFinal: (f) => patch((t) => ({ ...t, answer: f.answer, status: f.status, citations: f.citations, validation: f.validation, warning: f.warning, timings: f.timings_ms, mode: f.generation_mode })),
        onError: (m) => patch((t) => ({ ...t, status: "error", error: m })),
      }, ctrl.signal);
      patch((t) => (running(t) ? { ...t, status: "error", error: "The connection ended before the answer was finished." } : t));
    } catch (e) {
      patch((t) => ({ ...t, status: "error", error: (e as Error).message }));
    } finally {
      if (abort.current === ctrl) { abort.current = null; setBusy(false); } // else a newer stream owns the busy state
      setHistoryVersion((v) => v + 1);
    }
  }

  const show = (c: Citation, t: Turn) => setCite({ c, siblings: t.citations });
  function start(text: string) {
    setQ(text);
    requestAnimationFrame(() => { // once the text is in the field, select the first bracket so typing replaces it
      const el = input.current, open = text.indexOf("[");
      el?.focus();
      if (open >= 0) el?.setSelectionRange(open, text.indexOf("]") + 1);
    });
  }
  const docked = !!cite && wide;
  const title = turns.length || urlId ? conversations.items?.find((c) => c.id === convId)?.title ?? "Conversation" : "New conversation";

  return (
    <div className="flex h-full">
      <h1 className="sr-only">Research Chat</h1>
      <div className={cn("hidden w-64 shrink-0 flex-col border-r border-border lg:flex", docked && "lg:hidden 2xl:flex")}>
        <ConversationList list={conversations} current={urlId} onNew={() => newConversation()} onDeleted={deleted} />
      </div>
      <Sheet open={drawer} onOpenChange={setDrawer} side="left" title="Conversations">
        <ConversationList list={conversations} current={urlId} onNew={() => { setDrawer(false); newConversation(); }} onDeleted={deleted} onPick={() => setDrawer(false)} />
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-14 shrink-0 items-center gap-3 border-b border-border px-3 sm:px-5">
          <Button variant="outline" size="sm" className={cn("lg:hidden", docked && "lg:inline-flex 2xl:hidden")} onClick={() => setDrawer(true)}><History />Conversations</Button>
          <span className="min-w-0 flex-1 truncate text-sm font-medium" title={title}>{title}</span>
          {scope.length > 0 && <span className="hidden shrink-0 text-meta text-muted-foreground sm:inline">Searching {plural(scope.length, "document")}</span>}
        </div>
        <div className="scrollbar-thin flex-1 overflow-y-auto" onScroll={(e) => { const el = e.currentTarget; follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
          <div className="mx-auto max-w-3xl space-y-10 px-4 py-6 sm:px-5 sm:py-8">
            {loadError && (
              <ErrorNote className="flex flex-wrap items-center gap-3">{loadError}
                {urlId && <Button variant="outline" size="sm" onClick={() => openConversation(urlId)}><RotateCw />Try again</Button>}
              </ErrorNote>
            )}
            {loading && <div role="status" className="space-y-4"><span className="sr-only">Loading conversation</span><Skeleton className="ml-auto h-10 w-2/3" /><Skeleton className="h-40" /></div>}
            {empty && <p className="text-sm text-muted-foreground">No answers were saved in this conversation. Ask a question to continue it.</p>}
            {turns.length === 0 && !loading && !empty && !loadError && <ChatWelcome noDocuments={limits.data?.documents_used === 0} onPick={start} />}
            {turns.map((t) => (
              <ChatMessage key={t.id} turn={t} active={cite?.c ?? null} busy={busy} onCite={(c) => show(c, t)} onInspect={() => setInspect(t.trace)} onRetry={() => ask(t.question, t.id)} />
            ))}
            <div ref={bottom} />
          </div>
        </div>
        <Composer input={input} value={q} onChange={setQ} mode={mode} onMode={setMode} scope={scope} onScope={setScope} busy={busy} disabled={loading} onSend={send} onStop={stop} />
      </div>
      {docked ? <EvidencePanel citation={cite.c} siblings={cite.siblings} onCite={(c) => setCite({ ...cite, c })} onClose={() => setCite(null)} />
        : <SourcePreview citation={cite?.c ?? null} onClose={() => setCite(null)} />}
      <Sheet wide open={!!inspect} onOpenChange={(o) => !o && setInspect(null)} title="Retrieval inspector" subtitle="Every stage that produced this answer's evidence">
        <InspectorPanel trace={inspect} />
      </Sheet>
    </div>
  );
}
