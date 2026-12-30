import { lazy, Suspense } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, FileText, Layers, MessageSquare, MessagesSquare, ScanSearch, Search, Timer, Upload, Zap, type LucideIcon } from "lucide-react";
import { api } from "@/services/api";
import { useAsync } from "@/hooks/useAsync";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { EvidenceFigure } from "@/components/Brand";
import { PageBody, PageHeader } from "@/components/Layout";
import { StatusBadge } from "@/components/StatusBadge";
import { Button, Card, CardContent, CardHeader, CardTitle, Empty, ErrorNote, MetricCard, MetricStrip } from "@/components/ui/primitives";
import { Skeleton, SkeletonRows } from "@/components/ui/skeleton";
import { ActivityChart } from "@/features/dashboard/ActivityChart";
import { EvidenceQuality } from "@/features/dashboard/EvidenceQuality";
import { FileIcon } from "@/features/documents/FileIcon";
import { dailyActivity } from "@/lib/activity";
import { strategyChartData } from "@/lib/strategyChart";
import { STRATEGY_LABEL, fmt, fmtDate, fmtMs, plural } from "@/lib/utils";
import type { DocumentOut, Stats } from "@/types/api";

const StrategyBars = lazy(() => import("@/components/charts").then((m) => ({ default: m.StrategyBars })));
const RECENT = 100; // the API's page limit for conversations

const Later = ({ children }: { children: string }) => <span className="block py-1 text-base font-normal tracking-normal text-muted-foreground">{children}</span>;
const More = ({ to, children }: { to: string; children: React.ReactNode }) => <Link to={to} className="flex shrink-0 items-center gap-1 text-sm text-primary hover:underline">{children}<ArrowRight className="size-3.5" /></Link>;

export default function Dashboard() {
  const { data: s, error } = useAsync(api.stats, []);
  const docs = useAsync(() => api.documents(200), []);
  const chats = useAsync(() => api.history(0, RECENT), []);
  const limits = useAsync(api.limits, []);
  const days = useMediaQuery("(max-width: 639px)") ? 7 : 14; // 14 columns are too narrow to tap on a phone
  const max = limits.data?.max_documents;
  const waiting = error ? <Later>Unavailable</Later> : <Skeleton className="h-8 w-16" />;
  const fresh = s && !s.documents && !s.questions;

  return (
    <div>
      <PageHeader title="Research overview" description="Your knowledge base, retrieval activity and research performance."
        actions={!fresh && <><Button variant="outline" asChild><Link to="/chat"><MessagesSquare />Start researching</Link></Button><Button asChild><Link to="/documents"><Upload />Upload documents</Link></Button></>} />
      <PageBody>
        {error && <ErrorNote>Couldn't reach the server: {error}</ErrorNote>}
        {fresh ? <Welcome /> : <>
          <MetricStrip className="grid-cols-2 lg:grid-cols-5 [&>:first-child]:col-span-2 lg:[&>:first-child]:col-span-1">
            <MetricCard label="Total documents" icon={<FileText />} value={s?.documents ?? waiting} hint={max != null ? `Room for ${plural(Math.max(0, max - limits.data!.documents_used), "more document")}` : "In your library"} />
            <MetricCard label="Indexed chunks" icon={<Layers />} value={s?.chunks ?? waiting} hint={s?.documents ? `About ${Math.round(s.chunks / s.documents)} per document` : "Searchable passages"} />
            <MetricCard label="Questions asked" icon={<MessageSquare />} value={s?.questions ?? waiting} hint={s && `In ${plural(s.conversations, "conversation")}`} />
            <MetricCard label="Average retrieval" icon={<Timer />} value={!s ? waiting : s.avg_retrieval_latency_ms == null ? <Later>Not measured yet</Later> : fmtMs(s.avg_retrieval_latency_ms)} hint="Time to find the evidence" />
            <MetricCard label="Average generation" icon={<Zap />} value={!s ? waiting : s.avg_generation_latency_ms == null ? <Later>Not measured yet</Later> : fmtMs(s.avg_generation_latency_ms)}
              hint={s && !s.llm_configured ? "Quoting passages, no LLM key set" : "Time to write the answer"} />
          </MetricStrip>
          <div className="grid gap-6 xl:grid-cols-3">
            <Card className="min-w-0 xl:col-span-2">
              <CardHeader><CardTitle>Activity in the last {days} days</CardTitle></CardHeader>
              <CardContent>
                {docs.data && chats.data ? <ActivityChart days={dailyActivity(chats.data.items, docs.data.items, days)} />
                  : docs.error || chats.error ? <Empty title="Activity unavailable">{docs.error ?? chats.error}</Empty> : <Skeleton className="h-52" />}
                {chats.data && chats.data.total > RECENT && <p className="mt-3 text-meta text-muted-foreground">Counts your {RECENT} most recent conversations.</p>}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>How your answers held up</CardTitle></CardHeader>
              <CardContent>{!s ? (error ? <Empty title="Unavailable" /> : <SkeletonRows label="Loading answer checks" />)
                : Object.keys(s.validation_statuses).length ? <EvidenceQuality statuses={s.validation_statuses} />
                : <Empty title="No answers yet">Ask a question in <Link to="/chat" className="text-primary underline underline-offset-2">Research Chat</Link> and each citation is checked here.</Empty>}</CardContent>
            </Card>
          </div>
          <div className="grid gap-6 xl:grid-cols-3">
            <RecentDocuments docs={docs.data?.items} error={docs.error} />
            <QuickActions />
          </div>
        </>}
        {s?.is_admin && <System s={s} />}
      </PageBody>
    </div>
  );
}

const STEPS = [
  ["Upload your documents", "PDF, Word, text or Markdown files."],
  ["Let FYND RAG index the content", "Each file is split into passages that can be searched by meaning and by exact words."],
  ["Ask questions and explore evidence", "Every claim links to the passage behind it."],
];

function Welcome() {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="grid items-center gap-8 p-6 sm:p-10 lg:grid-cols-2">
        <div>
          <h2 className="max-w-[18ch] text-[clamp(1.75rem,3.2vw,2.5rem)] font-semibold leading-[1.1] tracking-[-0.03em]">Your research workspace starts here.</h2>
          <p className="mt-4 max-w-[52ch] leading-relaxed text-muted-foreground">Upload the documents you want to question. Answers quote and cite them, so you can check every claim against its source.</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Button className="h-11 px-5" asChild><Link to="/documents"><Upload />Upload your first document</Link></Button>
            <Button className="h-11 px-5" variant="outline" asChild><Link to="/inspector"><ScanSearch />See how retrieval works</Link></Button>
          </div>
        </div>
        <EvidenceFigure className="mx-auto w-full max-w-lg" />
      </div>
      <ol className="grid border-t border-border bg-sidebar sm:grid-cols-3 sm:divide-x sm:divide-border">
        {STEPS.map(([title, text], i) => (
          <li key={title} className="flex gap-4 p-5 sm:p-6"><span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-md bg-brand/15 text-sm font-semibold text-primary">{i + 1}</span><div><h3 className="text-section">{title}</h3><p className="mt-1 text-sm text-muted-foreground">{text}</p></div></li>
        ))}
      </ol>
    </section>
  );
}

function RecentDocuments({ docs, error }: { docs?: DocumentOut[]; error: string | null }) {
  return (
    <Card className="min-w-0 xl:col-span-2">
      <CardHeader><CardTitle>Recently added documents</CardTitle><More to="/documents">View all documents</More></CardHeader>
      {!docs ? <CardContent>{error ? <Empty title="Documents unavailable">{error}</Empty> : <SkeletonRows label="Loading documents" className="h-12" />}</CardContent>
        : !docs.length ? <Empty title="No documents yet">Upload one to start asking about it.</Empty> : (
          <ul className="divide-y divide-border border-t border-border">
            {docs.slice(0, 5).map((d) => (
              <li key={d.id}>
                <Link to={`/documents?open=${d.id}`} className="flex items-center gap-3.5 px-5 py-3 transition-colors last:rounded-b-xl hover:bg-elevated">
                  <FileIcon type={d.file_type} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{d.filename}</span><span className="text-meta text-muted-foreground">{plural(d.total_chunks, "chunk")}, added {fmtDate(d.created_at)}</span></span>
                  <StatusBadge job status={d.ingestion_status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
    </Card>
  );
}

const ACTIONS: { to: string; icon: LucideIcon; title: string; text: string }[] = [
  { to: "/documents", icon: Upload, title: "Upload a document", text: "Add a file to your knowledge base" },
  { to: "/chat", icon: MessagesSquare, title: "Start researching", text: "Ask a question, get cited answers" },
  { to: "/inspector", icon: ScanSearch, title: "Inspect retrieval", text: "Compare how each strategy ranks passages" },
  { to: "/documents#library", icon: Search, title: "Explore your knowledge base", text: "Search your files and read their passages" },
];

const QuickActions = () => (
  <Card>
    <CardHeader><CardTitle>Quick actions</CardTitle></CardHeader>
    <ul className="px-2 pb-2">
      {ACTIONS.map(({ to, icon: Icon, title, text }) => (
        <li key={title}><Link to={to} className="group flex items-center gap-3.5 rounded-lg px-3 py-2.5 transition-colors hover:bg-elevated">
          <Icon className="size-[18px] shrink-0 text-primary" />
          <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{title}</span><span className="block text-meta text-muted-foreground">{text}</span></span>
          <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </Link></li>
      ))}
    </ul>
  </Card>
);

/** Administrators only: the latest benchmark and where the time goes. */
function System({ s }: { s: Stats }) {
  const ev = s.latest_evaluation?.metrics;
  const shown = ev?.retrieval?.hybrid_rerank ? "hybrid_rerank" : "hybrid";
  const best = ev?.retrieval?.[shown];
  const k = ev?.k ?? 5;
  const ragas = ev?.ragas;
  const stages = Object.entries(s.stage_latency_ms).sort((a, b) => b[1] - a[1]);
  return (
    <section className="space-y-6 border-t border-border pt-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-section">System performance</h2><p className="mt-0.5 text-sm text-muted-foreground">{s.latest_evaluation ? `${STRATEGY_LABEL[shown]} in the benchmark of ${fmtDate(s.latest_evaluation.created_at)}: ${ev?.questions} questions over ${ev?.corpus.chunks} chunks.` : "Only administrators see this section."}</p></div>
        <More to="/evaluation">Open Evaluation</More>
      </div>
      {ev && (
        <MetricStrip className="grid-cols-2 lg:grid-cols-4">
          <MetricCard label={`Precision@${k}`} value={fmt(best?.[`precision@${k}`] as number)} hint="Retrieved passages that are relevant" />
          <MetricCard label={`Recall@${k}`} value={fmt(best?.[`recall@${k}`] as number)} hint="Relevant passages that were found" />
          <MetricCard label="MRR" value={fmt(best?.mrr as number)} hint="How early the first relevant one comes" />
          <MetricCard label="Faithfulness (RAGAS)" value={ragas?.status === "completed" ? fmt(ragas.faithfulness as number) : <Later>Not measured</Later>} hint={ragas && ragas.status !== "completed" ? ragas.reason ?? ragas.status : undefined} />
        </MetricStrip>
      )}
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="min-w-0 xl:col-span-2">
          <CardHeader><CardTitle>Retrieval strategies compared</CardTitle></CardHeader>
          <CardContent>{ev ? <Suspense fallback={<Skeleton className="h-[280px]" />}><StrategyBars {...strategyChartData(ev)} /></Suspense>
            : <Empty title="No evaluation yet"><Link className="text-primary underline underline-offset-2" to="/evaluation">Run the benchmark</Link> to compare the strategies with measured results.</Empty>}</CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Average time per stage</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {stages.length ? stages.map(([name, v]) => (
              <div key={name} className="text-meta">
                <div className="flex justify-between"><span className="text-muted-foreground">{name.replace(/_/g, " ")}</span><span className="tabular-nums">{fmtMs(v)}</span></div>
                <div className="mt-1 h-1.5 rounded-full bg-muted"><div className="h-1.5 rounded-full bg-brand" style={{ width: `${Math.max(2, (v / stages[0][1]) * 100)}%` }} /></div>
              </div>
            )) : <Empty title="No traffic since the server started" />}
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
