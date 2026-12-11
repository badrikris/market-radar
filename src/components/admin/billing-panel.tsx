"use client";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { api, ErrorBlock, LoadingBlock, useResource } from "@/components/settings/shared";
import { safeHref } from "@/components/feed/client";
import { cn, formatDateTime, humanise } from "@/lib/utils";

/** Billing & runs: live progress of the current run, cost per run, and daily and monthly totals. Administrators only. */

interface Totals { ai: number; search: number; total: number; runs: number }
interface BillingRun {
  id: string; kind: string; trigger: string; status: string; started_at: string | null; finished_at: string | null; created_at: string;
  runner: string | null; runner_url: string | null; est_tokens: number; ai_cost: number; search_cost: number; total_cost: number;
  search_calls: number; search_estimated: boolean; ai_calls: number; ai_calls_recorded: number;
}
interface Billing {
  timezone: string;
  totals: { today: Totals; month: Totals; last30: Totals };
  limits: { maxCostUsdPerRun: number; maxTokensPerRun: number; maxSearchCallsPerRun: number; monthlyBudgetUsd: number };
  pricing: { models: Record<string, { tasks: string[]; input: number; output: number; listed: boolean }>; search: { provider: string; pricePerCallUsd: number }; embeddings: string };
  daily: (Totals & { day: string })[];
  monthly: (Totals & { month: string })[];
  modelsThisMonth: { model: string; calls: number; inputTokens: number; outputTokens: number; cost: number }[];
  runs: BillingRun[];
}
interface UsageRow { key: string; calls: number; inputTokens: number; outputTokens: number; cost: number }
interface RunUsage { recorded: boolean; byModel: UsageRow[]; byTask: UsageRow[]; byAgent: UsageRow[]; search: { provider: string; calls: number; cost: number }[] }
interface LiveEvent { id: number; level: "info" | "warn" | "error"; stage: string; message: string; data: unknown; created_at: string }
interface LiveRunRow {
  id: string; kind: string; trigger: string; status: string; started_at: string | null; finished_at: string | null; heartbeat_at: string | null; created_at: string;
  current_stage: string | null; progress: { stage?: string; label?: string; done?: number; total?: number; activity?: string | null };
  runner: string | null; runner_url: string | null; stats: { durationMs?: number; articlesProcessed?: number; newEvents?: number };
  est_tokens: number; est_cost_usd: number; search_calls: number | null; search_cost_usd: number | null; error: string | null;
  heartbeat_age_s: number | null; error_count: number; active: boolean; stale: boolean;
}

const usd = (v: number | null | undefined) => (v == null ? "—" : v === 0 ? "$0.00" : v < 0.01 ? `$${v.toFixed(4)}` : `$${v.toFixed(2)}`);
const num = (v: number | null | undefined) => (v == null ? "—" : Number(v).toLocaleString("en-GB"));
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : null);
const statusVariant = (s: string) => (s === "succeeded" ? "success" : s === "partial" ? "warning" : s === "failed" ? "danger" : s === "running" || s === "queued" ? "brand" : "default") as "success" | "warning" | "danger" | "brand" | "default";

function seconds(s: number | null) {
  if (s == null) return "never";
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`;
}
function elapsed(from: string | null, to: string | null) {
  if (!from) return "—";
  const s = Math.max(0, Math.round(((to ? new Date(to).getTime() : Date.now()) - new Date(from).getTime()) / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

export function BillingPanel() {
  const { data, error, reload, loading } = useResource<Billing>("/api/admin/billing");
  if (error) return <ErrorBlock message={error} onRetry={reload} />;
  if (!data) return <LoadingBlock />;
  return (
    <div className="space-y-6">
      <LiveRun timezone={data.timezone} onRunFinished={reload} />
      <SpendSummary data={data} onRefresh={reload} loading={loading} />
      <RunCosts data={data} />
      <div className="grid gap-6 lg:grid-cols-2">
        <PeriodTable title="Daily totals (last 30 days)" rows={data.daily.map((d) => ({ ...d, label: d.day }))} />
        <PeriodTable title="Monthly totals" rows={data.monthly.map((m) => ({ ...m, label: m.month }))} />
      </div>
      <ModelsThisMonth data={data} />
      <PricingNote data={data} />
    </div>
  );
}

// ───────────────────────── Live run ─────────────────────────

function LiveRun({ timezone, onRunFinished }: { timezone: string; onRunFinished: () => void }) {
  const [run, setRun] = useState<LiveRunRow | null>(null);
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const cursor = useRef(0);
  const runId = useRef<string | null>(null);
  const wasActive = useRef(false);
  const logRef = useRef<HTMLOListElement>(null);
  const stick = useRef(true);

  const poll = useCallback(async () => {
    try {
      const j = await api<{ run: LiveRunRow | null; events: LiveEvent[]; cursor: number }>(`/api/admin/runs/live?after=${runId.current ? cursor.current : 0}`);
      if (!j.run) {
        setRun(null);
        setEvents([]);
      } else {
        const same = j.run.id === runId.current;
        if (!same) {
          // A different run became current: load its log from the start.
          runId.current = j.run.id;
          cursor.current = 0;
          const full = await api<{ events: LiveEvent[]; cursor: number }>(`/api/admin/runs/live?run=${j.run.id}&after=0`);
          setEvents(full.events);
          cursor.current = full.cursor;
        } else if (j.events.length) {
          setEvents((prev) => [...prev, ...j.events].slice(-1000));
          cursor.current = j.cursor;
        }
        setRun(j.run);
        if (wasActive.current && !j.run.active) onRunFinished();
        wasActive.current = j.run.active;
      }
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoaded(true);
    }
  }, [onRunFinished]);

  const active = run?.active ?? false;
  useEffect(() => {
    void poll();
    const t = setInterval(poll, active ? 4000 : 20000);
    return () => clearInterval(t);
  }, [poll, active]);

  useEffect(() => {
    const el = logRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [events]);

  if (!loaded) return <LoadingBlock />;
  if (error && !run) return <ErrorBlock message={error} onRetry={poll} />;
  if (!run) return <EmptyState title="No runs yet">Start one with Run now. Its progress and log appear here while it runs.</EmptyState>;

  const p = run.progress ?? {};
  const total = Number(p.total ?? 0), done = Number(p.done ?? 0);
  const ratio = total > 0 ? Math.min(1, done / total) : null;
  const href = safeHref(run.runner_url);
  const cost = run.est_cost_usd + (run.search_cost_usd ?? 0);

  return (
    <section aria-labelledby="live-run-title" className="rounded-md border border-border">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        <h3 id="live-run-title" className="text-sm font-semibold">{run.active ? "Run in progress" : "Latest run"}</h3>
        <Badge variant={statusVariant(run.status)}>{run.active ? <Loader2 className="size-3 animate-spin" /> : null}{humanise(run.status)}</Badge>
        <span className="text-xs text-muted">{humanise(run.kind)} · started {formatDateTime(run.started_at ?? run.created_at, timezone)}{run.runner ? ` · on ${run.runner === "github" ? "GitHub Actions" : run.runner}` : ""}</span>
        {href ? (
          <a href={href} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline dark:text-brand">
            GitHub Actions run <ExternalLink className="size-3" />
          </a>
        ) : null}
      </div>

      {run.stale ? (
        <p role="alert" className="flex items-start gap-2 border-b border-border bg-amber-50/60 px-4 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>No heartbeat for {seconds(run.heartbeat_age_s).replace(" ago", "")}. The run may be stuck or its process may have stopped.{href ? " Check the GitHub Actions run." : ""} A run with no heartbeat for 15 minutes is marked failed and can be started again.</span>
        </p>
      ) : null}

      <dl className="grid grid-cols-2 gap-px bg-border sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Stage" value={p.label || humanise(run.current_stage ?? "—")} />
        <Stat label="Progress" value={total > 0 ? `${num(done)} of ${num(total)}` : "—"} />
        <Stat label="Last heartbeat" value={seconds(run.heartbeat_age_s)} tone={run.stale ? "warn" : undefined} />
        <Stat label={run.active ? "Running for" : "Duration"} value={elapsed(run.started_at, run.active ? null : run.finished_at)} />
        <Stat label={run.active ? "Cost so far" : "Cost"} value={usd(cost)} hint={`AI ${usd(run.est_cost_usd)} · search ${usd(run.search_cost_usd)}`} />
        <Stat label="Errors" value={num(run.error_count)} tone={run.error_count ? "warn" : undefined} />
      </dl>

      {ratio != null && run.active ? (
        <div className="px-4 pt-3">
          <div role="progressbar" aria-label={p.label ?? "Progress"} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} className="h-1.5 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full bg-brand" style={{ width: `${Math.round(ratio * 100)}%` }} />
          </div>
        </div>
      ) : null}
      {run.active && p.activity ? <p className="px-4 pt-2 text-xs text-muted">Working on: <span className="font-mono">{p.activity}</span></p> : null}
      {run.error ? <p className="px-4 pt-2 text-sm text-red-600">{run.error}</p> : null}

      <div className="p-4">
        <div className="mb-1.5 flex items-center gap-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">Run log</h4>
          {run.active ? <span className="text-[11px] text-muted">updates every 4 seconds</span> : null}
          {error ? <span className="text-[11px] text-red-600">{error}</span> : null}
        </div>
        {!events.length ? (
          <p className="text-sm text-muted">
            {run.active && !run.current_stage
              ? "This run started on an earlier version that does not write a live log. Only its heartbeat and totals are shown. The next run will log its progress here."
              : "No log lines yet."}
          </p>
        ) : (
          <ol
            ref={logRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
            }}
            className="max-h-80 overflow-y-auto rounded border border-border bg-surface-2 py-1 font-mono text-[11.5px] leading-5"
            aria-live="polite"
          >
            {events.map((e) => (
              <li key={e.id} className="flex gap-2 px-2">
                <span className="shrink-0 text-muted">{new Date(e.created_at).toLocaleTimeString("en-GB", { timeZone: timezone })}</span>
                <span className={cn("w-12 shrink-0", e.level === "error" ? "text-red-600" : e.level === "warn" ? "text-amber-700 dark:text-amber-400" : "text-muted")}>{e.level}</span>
                <span className="w-20 shrink-0 truncate text-muted">{e.stage}</span>
                <span className={cn("min-w-0 break-words", e.level === "error" && "text-red-700 dark:text-red-400")}>{e.message}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "warn" }) {
  return (
    <div className="bg-surface px-4 py-2.5">
      <dt className="text-[11px] text-muted">{label}</dt>
      <dd className={cn("truncate text-sm font-medium tabular-nums", tone === "warn" && "text-amber-700 dark:text-amber-400")} title={hint ?? value}>{value}</dd>
      {hint ? <dd className="truncate text-[11px] text-muted">{hint}</dd> : null}
    </div>
  );
}

// ───────────────────────── Spend ─────────────────────────

function SpendSummary({ data, onRefresh, loading }: { data: Billing; onRefresh: () => void; loading: boolean }) {
  const budget = data.limits.monthlyBudgetUsd;
  const used = pct(data.totals.month.total, budget);
  const cards: { label: string; t: Totals; note?: React.ReactNode }[] = [
    { label: "Today", t: data.totals.today },
    {
      label: "This month",
      t: data.totals.month,
      note: budget > 0 ? <span className={cn(used != null && used >= 90 && "text-amber-700 dark:text-amber-400")}>{used}% of {usd(budget)} monthly budget</span> : "No monthly budget set",
    },
    { label: "Last 30 days", t: data.totals.last30 },
  ];
  return (
    <section>
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-sm font-semibold">Spend</h3>
        <span className="text-xs text-muted">Estimated. Times in {data.timezone}.</span>
        <Button size="sm" variant="ghost" className="ml-auto" onClick={onRefresh} disabled={loading} aria-label="Refresh billing"><RefreshCw className={cn(loading && "animate-spin")} /></Button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="rounded-md border border-border px-3 py-2">
            <p className="text-[11px] text-muted">{c.label}</p>
            <p className="text-lg font-semibold tabular-nums">{usd(c.t.total)}</p>
            <p className="text-[11px] text-muted">AI {usd(c.t.ai)} · search {usd(c.t.search)} · {c.t.runs} run{c.t.runs === 1 ? "" : "s"}</p>
            {c.note ? <p className="text-[11px] text-muted">{c.note}</p> : null}
          </div>
        ))}
        <div className="rounded-md border border-border px-3 py-2">
          <p className="text-[11px] text-muted">Limits per run</p>
          <p className="text-lg font-semibold tabular-nums">{usd(data.limits.maxCostUsdPerRun)} <span className="text-xs font-normal text-muted">AI</span></p>
          <p className="text-[11px] text-muted">{num(data.limits.maxTokensPerRun)} tokens · {num(data.limits.maxSearchCallsPerRun)} searches</p>
          <p className="text-[11px] text-muted">Change in Settings → Cost &amp; limits</p>
        </div>
      </div>
    </section>
  );
}

function RunCosts({ data }: { data: Billing }) {
  const [open, setOpen] = useState<string | null>(null);
  const cap = data.limits.maxCostUsdPerRun;
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">Cost per run</h3>
      {!data.runs.length ? <p className="text-sm text-muted">No runs yet.</p> : (
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-left text-xs text-muted">
              <tr>
                <th className="px-3 py-2 font-medium">Run</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 text-right font-medium">AI calls</th>
                <th className="px-3 py-2 text-right font-medium">Tokens</th>
                <th className="px-3 py-2 text-right font-medium">AI cost</th>
                <th className="px-3 py-2 text-right font-medium">Searches</th>
                <th className="px-3 py-2 text-right font-medium">Search cost</th>
                <th className="px-3 py-2 text-right font-medium">Total</th>
                <th className="px-3 py-2 text-right font-medium" title="AI cost as a share of the per-run AI limit">Of AI limit</th>
                <th className="px-3 py-2"><span className="sr-only">Links</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.runs.map((r) => {
                const isOpen = open === r.id;
                const share = pct(r.ai_cost, cap);
                const href = safeHref(r.runner_url);
                return (
                  <Fragment key={r.id}>
                    <tr className="hover:bg-surface-2">
                      <td className="whitespace-nowrap px-3 py-2">
                        <button onClick={() => setOpen(isOpen ? null : r.id)} aria-expanded={isOpen} className="flex items-center gap-1 text-left">
                          {isOpen ? <ChevronDown className="size-3.5 text-muted" /> : <ChevronRight className="size-3.5 text-muted" />}
                          <span>
                            <span className="font-medium">{humanise(r.kind)}</span>
                            <span className="block text-xs text-muted">{formatDateTime(r.started_at ?? r.created_at, data.timezone)} · {r.trigger}</span>
                          </span>
                        </button>
                      </td>
                      <td className="px-3 py-2"><Badge variant={statusVariant(r.status)}>{humanise(r.status)}</Badge></td>
                      <td className="px-3 py-2 text-right tabular-nums">{num(Math.max(r.ai_calls_recorded, r.ai_calls))}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{num(r.est_tokens)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{usd(r.ai_cost)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{num(r.search_calls)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{usd(r.search_cost)}{r.search_estimated && r.search_calls ? <span className="text-muted" title="Estimated from the search call count at today's price"> *</span> : null}</td>
                      <td className="px-3 py-2 text-right font-medium tabular-nums">{usd(r.total_cost)}</td>
                      <td className={cn("px-3 py-2 text-right tabular-nums", share != null && share >= 90 && "text-amber-700 dark:text-amber-400")}>{share == null ? "—" : `${share}%`}</td>
                      <td className="px-3 py-2 text-right">
                        {href ? <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex text-muted hover:text-fg" aria-label="Open the GitHub Actions run"><ExternalLink className="size-3.5" /></a> : null}
                      </td>
                    </tr>
                    {isOpen ? (
                      <tr><td colSpan={10} className="bg-surface-2/50 px-4 py-3"><RunBreakdown id={r.id} /></td></tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-1.5 text-xs text-muted">* Runs from before usage tracking: search cost is the recorded call count × today&apos;s price, and there is no per-model breakdown.</p>
    </section>
  );
}

function RunBreakdown({ id }: { id: string }) {
  const { data, error, reload } = useResource<RunUsage>(`/api/admin/runs/${id}/usage`);
  if (error) return <ErrorBlock message={error} onRetry={reload} />;
  if (!data) return <LoadingBlock />;
  if (!data.recorded) return <p className="text-sm text-muted">No itemised usage for this run. It ran before usage tracking, or made no AI or search calls.</p>;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <UsageTable title="By model" rows={data.byModel} />
      <UsageTable title="By stage" rows={data.byTask.map((r) => ({ ...r, key: humanise(r.key) }))} />
      <UsageTable title="By agent" rows={data.byAgent.map((r) => ({ ...r, key: humanise(r.key) }))} />
      {data.search.length ? (
        <p className="text-xs text-muted lg:col-span-3">Web search: {data.search.map((s) => `${num(s.calls)} ${s.provider} calls, ${usd(s.cost)}`).join("; ")}</p>
      ) : null}
    </div>
  );
}

function UsageTable({ title, rows }: { title: string; rows: UsageRow[] }) {
  return (
    <div>
      <h4 className="mb-1 text-xs font-semibold">{title}</h4>
      {!rows.length ? <p className="text-xs text-muted">None</p> : (
        <table className="w-full text-xs">
          <thead className="text-left text-muted">
            <tr><th className="py-1 font-medium">Name</th><th className="py-1 text-right font-medium">Calls</th><th className="py-1 text-right font-medium">In / out tokens</th><th className="py-1 text-right font-medium">Cost</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-border">
                <td className="py-1 pr-2 font-mono">{r.key}</td>
                <td className="py-1 pl-3 text-right tabular-nums">{num(r.calls)}</td>
                <td className="py-1 pl-3 text-right tabular-nums">{num(r.inputTokens)} / {num(r.outputTokens)}</td>
                <td className="py-1 pl-3 text-right tabular-nums">{usd(r.cost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function PeriodTable({ title, rows }: { title: string; rows: (Totals & { label: string })[] }) {
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      {!rows.length ? <p className="text-sm text-muted">No runs in this period.</p> : (
        <div className="max-h-72 overflow-y-auto rounded-md border border-border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface-2 text-left text-xs text-muted">
              <tr><th className="px-3 py-2 font-medium">Period</th><th className="px-3 py-2 text-right font-medium">Runs</th><th className="px-3 py-2 text-right font-medium">AI</th><th className="px-3 py-2 text-right font-medium">Search</th><th className="px-3 py-2 text-right font-medium">Total</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.label}>
                  <td className="px-3 py-1.5 tabular-nums">{r.label}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{r.runs}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{usd(r.ai)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{usd(r.search)}</td>
                  <td className="px-3 py-1.5 text-right font-medium tabular-nums">{usd(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ModelsThisMonth({ data }: { data: Billing }) {
  if (!data.modelsThisMonth.length) return null;
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">AI usage this month by model</h3>
      <div className="max-w-2xl"><UsageTable title="" rows={data.modelsThisMonth.map((m) => ({ key: m.model, calls: m.calls, inputTokens: m.inputTokens, outputTokens: m.outputTokens, cost: m.cost }))} /></div>
    </section>
  );
}

function PricingNote({ data }: { data: Billing }) {
  const models = Object.entries(data.pricing.models);
  return (
    <section className="rounded-md border border-border px-4 py-3 text-xs text-muted">
      <p className="font-medium text-fg">How costs are worked out</p>
      <p className="mt-1">These are estimates, not invoices. AI cost is the token counts each provider response reports, multiplied by the price table below (USD per million tokens). Search cost is calls × the price per call. Compare with your Anthropic and search provider billing pages each month.</p>
      {models.length ? (
        <ul className="mt-2 space-y-0.5">
          {models.map(([model, p]) => (
            <li key={model}><span className="font-mono text-fg">{model}</span>: ${p.input} in / ${p.output} out{p.listed ? "" : " (not in the price table; default price used)"} · {p.tasks.map(humanise).join(", ")}</li>
          ))}
        </ul>
      ) : <p className="mt-2">AI is turned off.</p>}
      <p className="mt-1">Web search ({data.pricing.search.provider}): {usd(data.pricing.search.pricePerCallUsd)} per call. Free monthly credits from the provider are not deducted.</p>
      {data.pricing.embeddings !== "local" ? <p className="mt-1">Embedding calls ({data.pricing.embeddings}) are not included.</p> : null}
      <p className="mt-1">Change model prices with the AI_PRICE_OVERRIDES environment variable. Change search prices and the monthly budget in Settings → Cost &amp; limits.</p>
    </section>
  );
}
