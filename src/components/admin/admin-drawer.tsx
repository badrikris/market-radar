"use client";
import { useEffect, useState } from "react";
import { AlertTriangle, ArrowLeft, CheckCircle2, ChevronRight, Loader2, Play, RefreshCw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { EvalsPanel } from "@/components/admin/evals-panel";
import { BillingPanel } from "@/components/admin/billing-panel";
import { api, ErrorBlock, LoadingBlock, useResource } from "@/components/settings/shared";
import { cn, formatDateTime, humanise, timeAgo } from "@/lib/utils";

/** Operations drawer for administrators: billing and live run log, run history and detail, source health, evaluations. */

interface RunStats {
  sourcesAccessed?: number; sourcesFailed?: number; articlesProcessed?: number; articlesSeen?: number; duplicateArticles?: number;
  newEvents?: number; updatedEvents?: number; materialUpdates?: number; signalsCreated?: number; signalsUpdated?: number;
  insightsGenerated?: number; opportunitiesGenerated?: number; threatsGenerated?: number; searchCalls?: number; aiCalls?: number;
  aiTokens?: number; aiCostUsd?: number; durationMs?: number; stagesSkipped?: string[]; injectionAttemptsFlagged?: number; organisationsDiscovered?: number;
}
interface RunRow {
  id: string; slot_key: string; kind: string; trigger: string; status: string; attempt: number; scheduled_for: string | null;
  started_at: string | null; finished_at: string | null; heartbeat_at: string | null; stats: RunStats; est_tokens: number; est_cost_usd: number;
  error: string | null; created_at: string; triggered_by_name: string | null; error_count: number; lookback_from?: string | null; lookback_to?: string | null;
}
interface RunDetail {
  run: RunRow;
  steps: { id: string; agent: string; step: string; status: "ok" | "skipped" | "error"; tokens: number; cost_usd: number; started_at: string; finished_at: string | null; error_output: { error?: string } | null }[];
  errors: { id: string; agent: string; message: string; detail: string | null; created_at: string; source_name: string | null }[];
  agents: { agent: string; steps: number; errors: number; tokens: number; cost: number }[];
  briefing: { id: string; status: string; new_signals: number; updated_signals: number; significant_insights: number } | null;
}

const statusVariant = (s: string) => (s === "succeeded" ? "success" : s === "partial" ? "warning" : s === "failed" ? "danger" : s === "running" || s === "queued" ? "brand" : "default") as "success" | "warning" | "danger" | "brand" | "default";

function duration(r: Pick<RunRow, "started_at" | "finished_at" | "stats">) {
  const ms = r.stats?.durationMs || (r.started_at && r.finished_at ? new Date(r.finished_at).getTime() - new Date(r.started_at).getTime() : 0);
  if (!ms) return "—";
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}
const usd = (n: number | undefined | null) => (n == null ? "—" : `$${Number(n).toFixed(Number(n) < 1 ? 4 : 2)}`);
const num = (n: number | undefined | null) => (n == null ? "—" : Number(n).toLocaleString("en-GB"));

export type AdminTab = "billing" | "runs" | "sources" | "evals";

export function AdminDrawer({ open, onOpenChange, tab, onTabChange }: { open: boolean; onOpenChange: (v: boolean) => void; tab: AdminTab; onTabChange: (t: AdminTab) => void }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent title="Operations" description="Run cost and live progress, run history, source health and evaluation results." wide className="sm:max-w-5xl">
        {open ? (
          <Tabs value={tab} onValueChange={(v) => onTabChange(v as AdminTab)}>
            <TabsList className="mb-4">
              <TabsTrigger value="billing">Billing &amp; runs</TabsTrigger>
              <TabsTrigger value="runs">Run history</TabsTrigger>
              <TabsTrigger value="sources">Source health</TabsTrigger>
              <TabsTrigger value="evals">Evaluations</TabsTrigger>
            </TabsList>
            <TabsContent value="billing" className="outline-none"><BillingPanel /></TabsContent>
            <TabsContent value="runs" className="outline-none"><RunsPanel /></TabsContent>
            <TabsContent value="sources" className="outline-none"><SourceHealthPanel /></TabsContent>
            <TabsContent value="evals" className="outline-none"><EvalsPanel /></TabsContent>
          </Tabs>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

// ───────────────────────── Runs ─────────────────────────

function RunsPanel() {
  const { data, error, reload, loading } = useResource<{ runs: RunRow[] }>("/api/admin/runs?limit=50");
  const [selected, setSelected] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const active = data?.runs.some((r) => r.status === "running" || r.status === "queued");

  useEffect(() => {
    if (!active) return;
    const t = setInterval(reload, 8000);
    return () => clearInterval(t);
  }, [active, reload]);

  async function runNow() {
    setStarting(true);
    try {
      await api("/api/runs", { body: {} });
      toast.success("Intelligence run started");
      window.dispatchEvent(new Event("mr:refresh-status"));
      setTimeout(reload, 1500);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setStarting(false);
    }
  }

  if (selected) return <RunDetailView id={selected} onBack={() => { setSelected(null); reload(); }} />;
  if (error) return <ErrorBlock message={error} onRetry={reload} />;
  if (!data) return <LoadingBlock />;

  const last = data.runs.find((r) => r.status !== "running" && r.status !== "queued");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-muted">{last ? <>Last finished run: <Badge variant={statusVariant(last.status)}>{humanise(last.status)}</Badge> {timeAgo(last.finished_at ?? last.created_at)}</> : "No runs yet."}</p>
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="ghost" onClick={reload} disabled={loading} aria-label="Refresh"><RefreshCw className={cn(loading && "animate-spin")} /></Button>
          <Button size="sm" onClick={runNow} disabled={starting || !!active}>{starting || active ? <Loader2 className="animate-spin" /> : <Play />} {active ? "Run in progress" : "Run now"}</Button>
        </div>
      </div>
      {!data.runs.length ? (
        <EmptyState title="No agent runs yet">The first run scans the configured look-back window. Start one with Run now, or wait for the schedule.</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-left text-xs text-muted">
              <tr>
                <th className="px-3 py-2 font-medium">Run</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 text-right font-medium">Duration</th>
                <th className="px-3 py-2 text-right font-medium" title="Sources accessed / failed">Sources</th>
                <th className="px-3 py-2 text-right font-medium" title="Articles processed / duplicates">Articles</th>
                <th className="px-3 py-2 text-right font-medium" title="New / updated events">Events</th>
                <th className="px-3 py-2 text-right font-medium" title="Signals created / updated">Signals</th>
                <th className="px-3 py-2 text-right font-medium" title="Insights / opportunities">Ins./Opp.</th>
                <th className="px-3 py-2 text-right font-medium">Tokens</th>
                <th className="px-3 py-2 text-right font-medium">Cost</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.runs.map((r) => {
                const s = r.stats ?? {};
                return (
                  <tr key={r.id} className="cursor-pointer hover:bg-surface-2" onClick={() => setSelected(r.id)}>
                    <td className="whitespace-nowrap px-3 py-2">
                      <span className="font-medium">{humanise(r.kind)}</span>
                      <span className="block text-xs text-muted">{formatDateTime(r.started_at ?? r.created_at)} · {r.trigger}{r.attempt > 1 ? ` · attempt ${r.attempt}` : ""}</span>
                    </td>
                    <td className="px-3 py-2">
                      <Badge variant={statusVariant(r.status)}>{r.status === "running" ? <Loader2 className="size-3 animate-spin" /> : null}{humanise(r.status)}</Badge>
                      {r.error_count ? <span className="ml-1 text-xs text-amber-700 dark:text-amber-400">{r.error_count} err</span> : null}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{duration(r)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{num(s.sourcesAccessed)}{s.sourcesFailed ? <span className="text-red-600"> / {s.sourcesFailed}</span> : null}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{num(s.articlesProcessed)}<span className="text-muted"> / {num(s.duplicateArticles)}</span></td>
                    <td className="px-3 py-2 text-right tabular-nums">{num(s.newEvents)}<span className="text-muted"> / {num(s.updatedEvents)}</span></td>
                    <td className="px-3 py-2 text-right tabular-nums">{num(s.signalsCreated)}<span className="text-muted"> / {num(s.signalsUpdated)}</span></td>
                    <td className="px-3 py-2 text-right tabular-nums">{num(s.insightsGenerated)}<span className="text-muted"> / {num(s.opportunitiesGenerated)}</span></td>
                    <td className="px-3 py-2 text-right tabular-nums">{num(r.est_tokens)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{usd(r.est_cost_usd)}</td>
                    <td className="px-2 py-2 text-muted"><ChevronRight className="size-4" /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted">Costs are estimates from token usage and list prices. Click a run for its step-by-step audit trail.</p>
    </div>
  );
}

function RunDetailView({ id, onBack }: { id: string; onBack: () => void }) {
  const { data, error, reload } = useResource<RunDetail>(`/api/admin/runs/${id}`);
  const running = data?.run.status === "running" || data?.run.status === "queued";
  useEffect(() => {
    if (!running) return;
    const t = setInterval(reload, 5000);
    return () => clearInterval(t);
  }, [running, reload]);
  const [stepFilter, setStepFilter] = useState<"all" | "error">("all");

  return (
    <div className="space-y-5">
      <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft /> All runs</Button>
      {error ? <ErrorBlock message={error} onRetry={reload} /> : !data ? <LoadingBlock /> : (
        <>
          <div className="flex flex-wrap items-start gap-3">
            <div>
              <h3 className="text-base font-semibold">{humanise(data.run.kind)} run <Badge variant={statusVariant(data.run.status)} className="ml-1 align-middle">{humanise(data.run.status)}</Badge></h3>
              <p className="mt-0.5 text-xs text-muted">
                {data.run.slot_key} · trigger {data.run.trigger}{data.run.triggered_by_name ? ` by ${data.run.triggered_by_name}` : ""} · attempt {data.run.attempt}
                <br />Started {formatDateTime(data.run.started_at)} · finished {formatDateTime(data.run.finished_at)} · {duration(data.run)}
                {data.run.lookback_from ? <><br />Window {formatDateTime(data.run.lookback_from)} → {formatDateTime(data.run.lookback_to ?? null)}</> : null}
              </p>
            </div>
          </div>
          {data.run.error ? <ErrorBlock message={data.run.error} /> : null}
          <StatsGrid run={data.run} />
          {data.run.stats?.stagesSkipped?.length ? (
            <div className="rounded-md border border-amber-300 bg-amber-50/50 px-3 py-2 text-sm dark:border-amber-500/30 dark:bg-amber-500/5">
              <p className="font-medium">Stages skipped</p>
              <ul className="mt-1 list-disc pl-5 text-xs text-muted">{data.run.stats.stagesSkipped.map((s, i) => <li key={i}>{s}</li>)}</ul>
            </div>
          ) : null}
          {data.agents.length ? (
            <section>
              <h4 className="mb-2 text-sm font-semibold">By agent</h4>
              <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {data.agents.map((a) => (
                  <div key={a.agent} className="rounded-md border border-border px-3 py-2">
                    <p className="text-sm font-medium">{humanise(a.agent)}</p>
                    <p className="text-xs text-muted">{a.steps} steps{a.errors ? <span className="text-red-600"> · {a.errors} errors</span> : null} · {num(a.tokens)} tokens · {usd(a.cost)}</p>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
          <section>
            <div className="mb-2 flex items-center gap-2">
              <h4 className="text-sm font-semibold">Steps ({data.steps.length})</h4>
              <div className="ml-auto flex gap-1 text-xs">
                {(["all", "error"] as const).map((f) => (
                  <button key={f} onClick={() => setStepFilter(f)} className={cn("rounded px-2 py-0.5", stepFilter === f ? "bg-surface-2 font-medium" : "text-muted hover:text-fg")}>{f === "all" ? "All" : "Errors only"}</button>
                ))}
              </div>
            </div>
            {!data.steps.length ? <p className="text-sm text-muted">No steps recorded.</p> : (
              <ol className="max-h-[420px] overflow-y-auto rounded-md border border-border">
                {data.steps.filter((s) => stepFilter === "all" || s.status === "error").map((s) => (
                  <li key={s.id} className="flex items-start gap-3 border-b border-border px-3 py-1.5 text-xs last:border-b-0">
                    {s.status === "ok" ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-600" aria-label="ok" /> : s.status === "error" ? <XCircle className="mt-0.5 size-3.5 shrink-0 text-red-600" aria-label="error" /> : <span className="mt-0.5 size-3.5 shrink-0 rounded-full border border-border" aria-label="skipped" />}
                    <span className="w-28 shrink-0 font-medium">{humanise(s.agent)}</span>
                    <span className="min-w-0 flex-1">
                      {s.step}
                      {s.error_output?.error ? <span className="block text-red-600">{s.error_output.error}</span> : null}
                    </span>
                    <span className="shrink-0 tabular-nums text-muted">{s.tokens ? `${num(s.tokens)} tok · ${usd(s.cost_usd)}` : ""}</span>
                    <span className="w-14 shrink-0 text-right tabular-nums text-muted">{s.finished_at ? `${Math.max(0, (new Date(s.finished_at).getTime() - new Date(s.started_at).getTime()) / 1000).toFixed(1)}s` : "…"}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
          <section>
            <h4 className="mb-2 text-sm font-semibold">Errors ({data.errors.length})</h4>
            {!data.errors.length ? <p className="text-sm text-muted">No errors recorded.</p> : (
              <ul className="space-y-2">
                {data.errors.map((e) => (
                  <li key={e.id} className="rounded-md border border-border px-3 py-2 text-sm">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="size-3.5 text-amber-600" />
                      <span className="font-medium">{humanise(e.agent)}</span>
                      {e.source_name ? <Badge>{e.source_name}</Badge> : null}
                      <span className="ml-auto text-xs text-muted">{formatDateTime(e.created_at)}</span>
                    </div>
                    <p className="mt-1">{e.message}</p>
                    {e.detail ? (
                      <details className="mt-1 text-xs text-muted">
                        <summary className="cursor-pointer">Detail</summary>
                        <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-surface-2 p-2 font-mono text-[11px]">{e.detail}</pre>
                      </details>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function StatsGrid({ run }: { run: RunRow }) {
  const s = run.stats ?? {};
  const items: [string, string][] = [
    ["Sources accessed", num(s.sourcesAccessed)],
    ["Sources failed", num(s.sourcesFailed)],
    ["Search calls", num(s.searchCalls)],
    ["Articles seen", num(s.articlesSeen)],
    ["Articles processed", num(s.articlesProcessed)],
    ["Duplicates", num(s.duplicateArticles)],
    ["New events", num(s.newEvents)],
    ["Updated events", num(s.updatedEvents)],
    ["Material updates", num(s.materialUpdates)],
    ["Signals created", num(s.signalsCreated)],
    ["Signals updated", num(s.signalsUpdated)],
    ["Insights", num(s.insightsGenerated)],
    ["Opportunities", num(s.opportunitiesGenerated)],
    ["Threats", num(s.threatsGenerated)],
    ["Organisations discovered", num(s.organisationsDiscovered)],
    ["Injection attempts flagged", num(s.injectionAttemptsFlagged)],
    ["AI calls", num(s.aiCalls)],
    ["AI tokens", num(run.est_tokens || s.aiTokens)],
    ["Estimated cost", usd(run.est_cost_usd ?? s.aiCostUsd)],
  ];
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border sm:grid-cols-4 lg:grid-cols-5">
      {items.map(([k, v]) => (
        <div key={k} className="bg-surface px-3 py-2">
          <dt className="text-[11px] text-muted">{k}</dt>
          <dd className="text-sm font-medium tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

// ───────────────────────── Source health ─────────────────────────

interface HealthRow {
  id: string; name: string; kind: string; url: string; category: string; reliability: string; active: boolean; health: string;
  last_fetched_at: string | null; last_success_at: string | null; last_error: string | null; consecutive_failures: number; recent_errors: number; articles_7d: number;
}

function SourceHealthPanel() {
  const { data, error, reload } = useResource<{ summary: Record<string, number>; sources: HealthRow[] }>("/api/admin/sources-health");
  const [filter, setFilter] = useState<"all" | "problems">("problems");
  if (error) return <ErrorBlock message={error} onRetry={reload} />;
  if (!data) return <LoadingBlock />;
  const rows = data.sources.filter((s) => filter === "all" || ["failing", "degraded", "never_fetched"].includes(s.health));
  const tone: Record<string, string> = { healthy: "text-emerald-700 dark:text-emerald-400", degraded: "text-amber-700 dark:text-amber-400", failing: "text-red-600", never_fetched: "text-muted", inactive: "text-muted" };
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {(["active", "healthy", "degraded", "failing", "never_fetched", "inactive"] as const).map((k) => (
          <div key={k} className="rounded-md border border-border px-3 py-2">
            <p className="text-[11px] text-muted">{humanise(k)}</p>
            <p className={cn("text-lg font-semibold tabular-nums", tone[k])}>{data.summary[k] ?? 0}</p>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2 text-xs">
        {(["problems", "all"] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={cn("rounded px-2 py-0.5", filter === f ? "bg-surface-2 font-medium" : "text-muted hover:text-fg")}>{f === "all" ? `All sources (${data.sources.length})` : "Needs attention"}</button>
        ))}
        <span className="ml-auto text-muted">Edit sources in Settings → Sources & RSS feeds.</span>
      </div>
      {!rows.length ? <EmptyState title="All active sources are healthy" /> : (
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-left text-xs text-muted">
              <tr><th className="px-3 py-2 font-medium">Source</th><th className="px-3 py-2 font-medium">Health</th><th className="px-3 py-2 font-medium">Last success</th><th className="px-3 py-2 text-right font-medium">Failures</th><th className="px-3 py-2 text-right font-medium">Errors 7d</th><th className="px-3 py-2 text-right font-medium">Articles 7d</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((s) => (
                <tr key={s.id}>
                  <td className="max-w-[280px] px-3 py-2"><span className="font-medium">{s.name}</span><span className="block truncate text-xs text-muted" title={s.url}>{s.url}</span></td>
                  <td className="px-3 py-2 text-xs"><span className={cn("font-medium", tone[s.health])}>{humanise(s.health)}</span>{s.last_error ? <span className="block max-w-[240px] truncate text-muted" title={s.last_error}>{s.last_error}</span> : null}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs">{s.last_success_at ? timeAgo(s.last_success_at) : "Never"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{s.consecutive_failures}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{s.recent_errors}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{s.articles_7d}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
