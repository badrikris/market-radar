"use client";

import * as React from "react";
import { toast } from "sonner";
import { ExternalLink, Play, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, Label } from "@/components/ui/fields";
import { EmptyState, Skeleton } from "@/components/ui/states";
import { cn, humanise, timeAgo } from "@/lib/utils";
import type { EvalSummary, Severity, SubjectType } from "@/lib/eval/types";
import type { EvalRunView, FindingView } from "@/lib/eval/store";

interface Overview {
  runs: EvalRunView[];
  latest: EvalRunView | null;
  running: boolean;
  aiConfigured: boolean;
  enabled: boolean;
  findingCounts: { subjectType: SubjectType; severity: Severity; count: number }[];
}

const pct = (v: number | null | undefined) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const five = (v: number | null | undefined) => (v == null ? "—" : `${v.toFixed(1)} / 5`);

const SEVERITY_VARIANT: Record<Severity, "danger" | "warning" | "default"> = { critical: "danger", warning: "warning", info: "default" };

function Metric({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "ok" | "bad" | null }) {
  return (
    <div className="border-l border-border pl-3">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={cn("mt-0.5 text-lg font-semibold tabular-nums", tone === "bad" && "text-red-700 dark:text-red-400", tone === "ok" && "text-fg")}>{value}</dd>
      {hint ? <dd className="text-xs text-muted">{hint}</dd> : null}
    </div>
  );
}

type FeedKey = "strategicShareTop20" | "offScopeShareTop20" | "avgPairwiseSimilarity" | "redundancy" | "mixDeviation" | "explanationCoverage" | "negativeMatchShare" | "positiveMatchShare" | "followCoverage" | "freshShare7d" | "medianAgeDays";
const FEED_ROWS: { key: FeedKey; label: string; target?: (t: EvalSummary["feed"]["targets"]) => { text: string; ok: (v: number) => boolean }; fmt?: (v: number) => string }[] = [
  { key: "strategicShareTop20", label: "Strategic items in top 20", target: (t) => ({ text: `≥ ${pct(t.minStrategicShareTop20)}`, ok: (v) => v >= t.minStrategicShareTop20 }) },
  { key: "offScopeShareTop20", label: "Off-scope items in top 20", target: (t) => ({ text: `≤ ${pct(t.maxOffScopeShareTop20 ?? 0.1)}`, ok: (v) => v <= (t.maxOffScopeShareTop20 ?? 0.1) }) },
  { key: "avgPairwiseSimilarity", label: "Average pairwise similarity", target: (t) => ({ text: `≤ ${t.maxAvgSimilarity}`, ok: (v) => v <= t.maxAvgSimilarity }), fmt: (v) => v.toFixed(2) },
  { key: "redundancy", label: "Adjacent redundancy", target: (t) => ({ text: `≤ ${pct(t.maxRedundancy)}`, ok: (v) => v <= t.maxRedundancy }) },
  { key: "mixDeviation", label: "Mix deviation from target", target: (t) => ({ text: `≤ ${t.maxMixDeviation}`, ok: (v) => v <= t.maxMixDeviation }), fmt: (v) => v.toFixed(2) },
  { key: "explanationCoverage", label: "Specific explanations", target: (t) => ({ text: `≥ ${pct(t.minExplanationCoverage)}`, ok: (v) => v >= t.minExplanationCoverage }) },
  { key: "negativeMatchShare", label: "Items resembling negative feedback", target: (t) => ({ text: `≤ ${pct(t.maxNegativeMatchShare)}`, ok: (v) => v <= t.maxNegativeMatchShare }) },
  { key: "positiveMatchShare", label: "Items resembling saved items" },
  { key: "followCoverage", label: "Followed interests represented" },
  { key: "freshShare7d", label: "Published in the last 7 days" },
  { key: "medianAgeDays", label: "Median item age", fmt: (v) => `${v.toFixed(1)} days` },
];

function Scorecard({ run, aiConfigured }: { run: EvalRunView; aiConfigured: boolean }) {
  const s = run.summary as EvalSummary;
  const v = s.validity, j = s.judge, r = s.relevance, f = s.feed, h = s.hygiene;
  const items = v ? v.checked.insights + v.checked.opportunities + v.checked.threats : 0;
  return (
    <div className="space-y-6">
      <section aria-labelledby="eval-validity">
        <h3 id="eval-validity" className="mb-3 text-sm font-medium">Validity <span className="font-normal text-muted">· deterministic checks</span></h3>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Metric label="Pass rate (no critical)" value={pct(v?.passRate)} hint={`${items} items: ${v?.checked.insights ?? 0} insights, ${v?.checked.opportunities ?? 0} opportunities, ${v?.checked.threats ?? 0} threats`} tone={v?.passRate != null && v.passRate < 0.9 ? "bad" : "ok"} />
          <Metric label="Clean rate (no warnings)" value={pct(v?.cleanRate)} />
          <Metric label="Evaluator actions" value={`${(v?.actions.retracted ?? 0) + (v?.actions.downgraded ?? 0)}`} hint={`${v?.actions.retracted ?? 0} retracted · ${v?.actions.downgraded ?? 0} downgraded`} />
          <Metric label="Findings" value={`${s.counts?.critical ?? 0} critical`} hint={`${s.counts?.warning ?? 0} warnings · ${s.counts?.info ?? 0} info`} tone={(s.counts?.critical ?? 0) > 0 ? "bad" : "ok"} />
        </dl>
      </section>

      <section aria-labelledby="eval-judge">
        <h3 id="eval-judge" className="mb-3 flex items-center gap-2 text-sm font-medium">
          TNQ relevance and strategic validity <Badge variant="brand">AI interpretation</Badge>
        </h3>
        {j?.status === "skipped" ? (
          <p className="text-sm text-muted">
            {aiConfigured ? `Not run: ${j.reason ?? "skipped"}.` : "Configuration required: the AI judge needs an AI provider. Deterministic checks still run."}
          </p>
        ) : (
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            <Metric label="TNQ relevance" value={five(j?.averages.tnq_relevance)} />
            <Metric label="Factual grounding" value={five(j?.averages.factual_grounding)} />
            <Metric label="Logical validity" value={five(j?.averages.logical_validity)} />
            <Metric label="Actionability" value={five(j?.averages.actionability)} />
            <Metric label="Specificity" value={five(j?.averages.specificity)} />
            <Metric label="Novelty" value={five(j?.averages.novelty)} />
          </dl>
        )}
        {j && j.status !== "skipped" ? <p className="mt-2 text-xs text-muted">{j.sampled} items sampled{j.status === "partial" ? ` · partial: ${j.reason ?? ""}` : ""}.</p> : null}
        {r && r.status !== "skipped" ? (
          <p className="mt-1 text-xs text-muted">
            Classifier calibration: {r.sampled} signals spot-checked, mean absolute difference {r.meanAbsError ?? "—"}, {r.misScored} possibly mis-scored.
          </p>
        ) : null}
      </section>

      <section aria-labelledby="eval-feed">
        <h3 id="eval-feed" className="mb-3 text-sm font-medium">Feed relevance <span className="font-normal text-muted">· For You, aggregate across {f?.users ?? 0} active users</span></h3>
        {f?.status !== "ok" ? (
          <p className="text-sm text-muted">Not evaluated: {f?.reason ?? "no data"}.</p>
        ) : (
          <>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted">
                <tr><th className="py-1.5 font-normal">Metric</th><th className="py-1.5 text-right font-normal">Value</th><th className="py-1.5 text-right font-normal">Target</th></tr>
              </thead>
              <tbody>
                {FEED_ROWS.map((row) => {
                  const val = f.metrics[row.key] as number | null | undefined;
                  const t = row.target?.(f.targets);
                  const suppressed = f.suppressed.includes(row.key);
                  const bad = val != null && t ? !t.ok(val) : false;
                  return (
                    <tr key={row.key} className="border-t border-border">
                      <td className="py-1.5">{row.label}</td>
                      <td className={cn("py-1.5 text-right tabular-nums", bad && "text-red-700 dark:text-red-400")}>
                        {suppressed ? <span className="text-xs text-muted">Hidden (fewer than 3 users)</span> : val == null ? "—" : row.fmt ? row.fmt(val) : pct(val)}
                      </td>
                      <td className="py-1.5 text-right text-muted tabular-nums">{t?.text ?? ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {f.metrics.mix && f.metrics.targetMix ? (
              <p className="mt-2 text-xs text-muted">
                Mix (actual / target): {(["interest", "strategic", "adjacent", "practice", "serendipity"] as const).map((b) => `${b === "practice" ? "Product practice" : humanise(b)} ${pct(f.metrics.mix![b] ?? 0)} / ${pct(f.metrics.targetMix![b] ?? 0)}`).join(" · ")}
              </p>
            ) : null}
          </>
        )}
        {h ? (
          <p className="mt-2 text-xs text-muted">
            Feed hygiene: {h.missingSourceUrl} without source URL · {h.insecureThumbnails} non-HTTPS thumbnails · {h.injectionHighRank} injection-flagged ranking high · {h.possibleDuplicates} possible missed merges · {h.implausibleDates} implausible dates.
          </p>
        ) : null}
      </section>
    </div>
  );
}

function Findings({ runId }: { runId: string }) {
  const [severity, setSeverity] = React.useState<"" | Severity>("");
  const [subject, setSubject] = React.useState<"" | SubjectType>("");
  const [data, setData] = React.useState<FindingView[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let alive = true;
    setData(null);
    const q = new URLSearchParams();
    if (severity) q.set("severity", severity);
    if (subject) q.set("subject", subject);
    fetch(`/api/admin/evals/${runId}?${q}`)
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`))))
      .then((d: { findings: FindingView[] }) => alive && (setData(d.findings), setError(null)))
      .catch((e: Error) => alive && setError(e.message));
    return () => { alive = false; };
  }, [runId, severity, subject]);

  return (
    <section aria-labelledby="eval-findings">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <h3 id="eval-findings" className="text-sm font-medium">Findings</h3>
        <div className="flex gap-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="eval-sev" className="text-xs text-muted">Severity</Label>
            <Select id="eval-sev" value={severity} onChange={(e) => setSeverity(e.target.value as Severity | "")}>
              <option value="">All</option><option value="critical">Critical</option><option value="warning">Warning</option><option value="info">Info</option>
            </Select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="eval-sub" className="text-xs text-muted">Subject</Label>
            <Select id="eval-sub" value={subject} onChange={(e) => setSubject(e.target.value as SubjectType | "")}>
              <option value="">All</option><option value="insight">Insights</option><option value="opportunity">Opportunities</option><option value="threat">Threats</option><option value="signal">Signals</option><option value="feed">Feed</option>
            </Select>
          </div>
        </div>
      </div>
      {error ? <EmptyState tone="error" title="Could not load findings">{error}</EmptyState>
        : !data ? <div className="space-y-2"><Skeleton className="h-12" /><Skeleton className="h-12" /><Skeleton className="h-12" /></div>
        : !data.length ? <EmptyState title="No findings match these filters" />
        : (
          <ul className="divide-y divide-border border-y border-border">
            {data.map((f) => {
              const ai = f.check.startsWith("judge.") || f.check === "relevance_calibration";
              return (
                <li key={f.id} className="py-3">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <Badge variant={SEVERITY_VARIANT[f.severity]}>{humanise(f.severity)}</Badge>
                    <span className="text-muted">{humanise(f.subjectType)} · {f.check.replace(/[._]/g, " ")}</span>
                    {f.score != null ? <span className="text-muted tabular-nums">· score {f.score}</span> : null}
                    {ai ? <Badge variant="brand">AI interpretation</Badge> : null}
                  </div>
                  {f.subjectTitle ? (
                    <p className="mt-1 text-sm font-medium">
                      {f.sourceHref ? (
                        <a href={f.sourceHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-brand focus-visible:outline-2 focus-visible:outline-brand">
                          {f.subjectTitle}<ExternalLink className="size-3 shrink-0 text-muted" aria-label="(opens source in a new tab)" />
                        </a>
                      ) : f.subjectTitle}
                    </p>
                  ) : null}
                  <p className="mt-0.5 text-sm text-muted">{f.message}</p>
                  {typeof f.details.suggested_correction === "string" && f.details.suggested_correction ? (
                    <p className="mt-1 text-xs text-muted"><span className="font-medium text-fg">Suggested correction:</span> {f.details.suggested_correction}</p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
    </section>
  );
}

export function EvalsPanel() {
  const [data, setData] = React.useState<Overview | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [starting, setStarting] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const r = await fetch("/api/admin/evals");
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`);
      setData(d);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  React.useEffect(() => { void load(); }, [load]);
  React.useEffect(() => {
    if (!data?.running) return;
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [data?.running, load]);

  const run = async () => {
    setStarting(true);
    try {
      const r = await fetch("/api/admin/evals", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`);
      toast.success("Evaluation started");
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  if (error && !data) return <EmptyState tone="error" title="Could not load evaluations" action={<Button variant="outline" size="sm" onClick={() => void load()}><RefreshCw />Retry</Button>}>{error}</EmptyState>;
  if (!data) return <div className="space-y-3"><Skeleton className="h-8 w-48" /><Skeleton className="h-24" /><Skeleton className="h-40" /></div>;

  const latest = data.latest;
  const runButton = (
    <Button size="sm" onClick={() => void run()} disabled={starting || data.running}>
      {data.running ? <RefreshCw className="animate-spin" /> : <Play />}{data.running ? "Evaluating…" : "Run evaluation"}
    </Button>
  );

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Evaluations</h2>
          <p className="text-sm text-muted">
            Audits insights, opportunities, threats and the feed for validity and relevance to TNQ Tech.
            {latest ? ` Last run ${timeAgo(latest.finishedAt ?? latest.createdAt)} (${latest.kind}${latest.status !== "succeeded" ? `, ${latest.status}` : ""}).` : ""}
          </p>
          {!data.enabled ? <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">Automatic evaluation after pipeline runs is turned off.</p> : null}
        </div>
        {runButton}
      </div>

      {!data.aiConfigured ? (
        <p className="rounded-md border border-amber-300 bg-amber-50/50 px-3 py-2 text-sm dark:bg-amber-500/5">
          <span className="font-medium">Configuration required for the AI judge.</span> <span className="text-muted">Without an AI provider, only deterministic validity, feed and hygiene checks run.</span>
        </p>
      ) : null}

      {!latest ? (
        <EmptyState icon={<ShieldCheck />} title="No evaluations yet" action={runButton}>
          Evaluations run automatically after each pipeline run, or on demand.
        </EmptyState>
      ) : (
        <>
          {latest.status === "failed" ? <EmptyState tone="error" title="The latest evaluation failed">{latest.error}</EmptyState> : <Scorecard run={latest} aiConfigured={data.aiConfigured} />}
          <Findings runId={latest.id} />
          {data.runs.length > 1 ? (
            <section aria-labelledby="eval-history">
              <h3 id="eval-history" className="mb-2 text-sm font-medium">Recent evaluations</h3>
              <ul className="divide-y divide-border text-sm">
                {data.runs.map((r) => {
                  const s = r.summary as Partial<EvalSummary>;
                  return (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                      <span>{timeAgo(r.createdAt)} · {r.kind}</span>
                      <span className="text-muted tabular-nums">
                        {r.status === "running" ? "running" : `${pct(s.validity?.passRate)} pass · ${s.counts?.critical ?? 0} critical · relevance ${five(s.judge?.averages?.tnq_relevance)}`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
