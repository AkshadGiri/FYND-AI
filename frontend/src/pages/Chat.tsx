import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, ArrowUp, History, Layers, RotateCw, Square } from "lucide-react";
import { api, streamChat } from "@/services/api";
import { Button, Select, Badge } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/StatusBadge";
import { AnswerView, SourceList } from "@/features/chat/AnswerView";
import { ConversationList, useConversations } from "@/features/chat/ConversationList";
import { DocumentPicker, type Scope } from "@/features/chat/DocumentPicker";
import { SourcePreview } from "@/features/chat/SourcePreview";
import { InspectorPanel } from "@/features/inspector/InspectorPanel";
import { Skeleton } from "@/components/ui/skeleton";
import { Sheet } from "@/components/ui/sheet";
import { STRATEGY_LABEL, fmtMs } from "@/lib/utils";
import type { Citation, Mode, RetrievalTrace, Validation } from "@/types/api";

interface Turn {
  id: string;
  question: string; answer: string; status: string; citations: Citation[]; validation: Validation | null;
  warning: string | null; trace: RetrievalTrace | null; timings: Record<string, number>; mode?: string; error?: string;
}

export default function Chat() {
  const { id: urlId = null } = useParams();
  const navigate = useNavigate();
  const [historyVersion, setHistoryVersion] = useState(0);
  const conversations = useConversations(historyVersion);
  const [drawer, setDrawer] = useState(false);
  const [scope, setScope] = useState<Scope>([]);
  const [convId, setConvId] = useState<string | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<Mode>("hybrid_rerank");
  const [busy, setBusy] = useState(false);
  const [cite, setCite] = useState<Citation | null>(null);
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
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: "smooth" }); }, [turns]);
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
    setBusy(false); setLoadError(null); setLoading(false); setEmpty(false); setConvId(null); setTurns([]);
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
  const running = (t: Turn) => t.status === "streaming" || t.status === "validating";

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

  return (
    <div className="flex h-full">
      <div className="hidden w-64 shrink-0 flex-col border-r border-border lg:flex">
        <ConversationList list={conversations} current={urlId} onNew={() => newConversation()} onDeleted={deleted} />
      </div>
      <Sheet open={drawer} onOpenChange={setDrawer} side="left" title="Conversations">
        <ConversationList list={conversations} current={urlId} onNew={() => { setDrawer(false); newConversation(); }} onDeleted={deleted} onPick={() => setDrawer(false)} />
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center border-b border-border px-4 py-2 lg:hidden">
          <Button variant="ghost" size="sm" className="-ml-2" onClick={() => setDrawer(true)}><History />Conversations</Button>
        </div>
        <div className="scrollbar-thin flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl space-y-8 px-4 py-6 sm:px-5 sm:py-8">
            {loadError && (
              <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-300">{loadError}
                {urlId && <Button variant="outline" size="sm" onClick={() => openConversation(urlId)}><RotateCw />Try again</Button>}
              </div>
            )}
            {loading && <div role="status" className="space-y-4"><span className="sr-only">Loading conversation</span><Skeleton className="ml-auto h-10 w-2/3" /><Skeleton className="h-40" /></div>}
            {empty && <p className="text-sm text-muted-foreground">No answers were saved in this conversation. Ask a question to continue it.</p>}
            {turns.length === 0 && !loading && !empty && !loadError && (
              <div className="pt-16 text-center">
                <h2 className="text-xl font-semibold">Ask your documents</h2>
                <p className="mt-2 text-sm text-muted-foreground">Every factual paragraph is cited and independently validated against the retrieved passages.</p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  {["What does error PAY-4012 mean?", "Liveness vs readiness probes?", "Why do indexes slow down writes?"].map((s) => (
                    <button key={s} onClick={() => setQ(s)} className="rounded-full border border-border px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted">{s}</button>
                  ))}
                </div>
              </div>
            )}
            {turns.map((t) => (
              <div key={t.id} className="space-y-3">
                <div className="flex justify-end"><div className="max-w-[85%] rounded-lg bg-primary/15 px-4 py-2.5 text-sm">{t.question}</div></div>
                <div className="rounded-lg border border-border bg-card p-4 sm:p-5">
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    {t.status === "streaming" ? <Badge tone="primary">Generating…</Badge> : t.status !== "error" && <StatusBadge status={t.status} />}
                    {t.mode === "extractive" && <Badge>Extractive mode · no LLM configured</Badge>}
                    {t.validation && t.status !== "insufficient_evidence" && <Badge>coverage {(t.validation.citation_coverage * 100).toFixed(0)}% · supported {(t.validation.supported_ratio * 100).toFixed(0)}%</Badge>}
                    <span className="ml-auto flex items-center gap-3 font-mono text-[11px] text-muted-foreground">
                      {t.timings.retrieval_total != null && <span>retrieval {fmtMs(t.timings.retrieval_total)}</span>}
                      {t.timings.llm_generation != null && <span>generation {fmtMs(t.timings.llm_generation)}</span>}
                      {t.trace && <button className="flex items-center gap-1 text-primary hover:underline" onClick={() => setInspect(t.trace)}><Layers className="size-3" />Inspect</button>}
                    </span>
                  </div>
                  {t.error ? <p className="text-sm text-red-300">{t.error}</p> :
                    running(t) ? (t.answer ? <AnswerView text={t.answer} citations={t.citations} onCite={setCite} className="text-muted-foreground" />
                      : <p className="text-[15px] text-muted-foreground">Retrieving evidence…</p>) :
                    t.status === "stopped" ? (t.answer ? <>
                      <AnswerView text={t.answer} citations={t.citations} onCite={setCite} className="text-muted-foreground" />
                      <p className="mt-3 flex gap-2 text-xs text-amber-200"><AlertTriangle className="size-4 shrink-0" />Partial answer. Its citations were not validated.</p>
                    </> : <p className="text-sm text-muted-foreground">Stopped before an answer was written.</p>) :
                    <AnswerView text={t.answer} citations={t.citations} validation={t.validation} onCite={setCite} />}
                  {t.warning && <div className="mt-3 flex gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-200"><AlertTriangle className="size-4 shrink-0" />{t.warning}</div>}
                  {(t.status === "stopped" || t.status === "error") && (
                    <Button variant="outline" size="sm" className="mt-3" disabled={busy} onClick={() => ask(t.question, t.id)}><RotateCw />Retry</Button>
                  )}
                  {t.status !== "streaming" && <SourceList citations={t.citations} onCite={setCite} />}
                </div>
              </div>
            ))}
            <div ref={bottom} />
          </div>
        </div>
        <div className="border-t border-border p-4">
          <div className="mx-auto mb-2 flex max-w-3xl gap-2">
            <Select value={mode} onChange={(e) => setMode(e.target.value as Mode)} aria-label="Retrieval mode" className="shrink-0">
              {Object.entries(STRATEGY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Select>
            <DocumentPicker value={scope} onChange={setScope} />
          </div>
          <div className="mx-auto flex max-w-3xl items-end gap-2">
            <textarea value={q} onChange={(e) => setQ(e.target.value)} rows={1} aria-label="Question" placeholder="Ask your documents…"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
              className="max-h-40 min-h-9 flex-1 resize-none rounded-md border border-border bg-background px-3 py-2 text-base focus:outline-none md:text-sm focus:ring-2 focus:ring-primary/50" />
            {busy ? <Button size="icon" className="size-9" variant="outline" onClick={stop} aria-label="Stop"><Square /></Button>
              : <Button size="icon" className="size-9" onClick={send} disabled={!q.trim() || loading} aria-label="Send"><ArrowUp /></Button>}
          </div>
        </div>
      </div>
      <SourcePreview citation={cite} onClose={() => setCite(null)} />
      <Sheet open={!!inspect} onOpenChange={(o) => !o && setInspect(null)} title="Retrieval inspector" subtitle="Every stage that produced this answer's evidence">
        <InspectorPanel trace={inspect} />
      </Sheet>
    </div>
  );
}
