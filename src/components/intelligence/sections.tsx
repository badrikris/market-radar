import { AlertTriangle, KeyRound, Radar, Search } from "lucide-react";
import { RunNowButton } from "./run-button";
import { EmptyState } from "@/components/ui/states";
import type { Briefing, SignalRef, ThreatView } from "@/lib/intel/queries";
import { formatDateTime } from "@/lib/utils";
import { AiLabel, ConfidenceBadge, EvidenceBadge, Field, SectionHeader, SignalList } from "./bits";

/** Static briefing sections (server-rendered). */

export function NoBriefing({ running, nextRunAt, timezone, isAdmin }: { running: boolean; nextRunAt: string | null; timezone: string; isAdmin: boolean }) {
  return (
    <EmptyState icon={<Radar />} title={running ? "First intelligence scan in progress" : "No briefing yet"} className="mt-8 py-16">
      {running ? (
        <p>The agent is collecting and analysing the last 30 days of market developments. The briefing will appear here when the run finishes.</p>
      ) : (
        <p>
          Briefings are generated on demand. {isAdmin ? "Press “Run now” to scan the last 30 days and build the first briefing." : "Ask an administrator to start a run."}
          {nextRunAt ? <> An automatic run is also scheduled for <strong>{formatDateTime(nextRunAt, timezone)} IST</strong>.</> : null}
        </p>
      )}
      {isAdmin ? <div className="mt-4 flex justify-center"><RunNowButton running={running} /></div> : null}
    </EmptyState>
  );
}

export function ConfigRequired({ missing, provider }: { missing: string[]; provider: string }) {
  return (
    <section aria-labelledby="config-title" className="rounded-lg border border-amber-300 bg-amber-50/60 p-5 dark:border-amber-500/40 dark:bg-amber-500/5">
      <div className="flex items-start gap-3">
        <KeyRound className="mt-0.5 size-5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
        <div className="space-y-2 text-sm">
          <h2 id="config-title" className="text-base font-semibold">Configuration required for AI analysis</h2>
          <p>
            This briefing was produced without an AI provider, so there is no executive summary, insight synthesis, opportunity exploration or critic review.
            Nothing on this page has been invented to fill the gap.
          </p>
          <div>
            <p className="font-medium">Missing server environment variables</p>
            {missing.length ? (
              <ul className="mt-1 flex flex-wrap gap-1.5">{missing.map((m) => <li key={m}><code className="rounded border border-border bg-surface px-1.5 py-0.5 text-xs">{m}</code></li>)}</ul>
            ) : (
              <p className="text-muted">{provider === "none" ? "The AI provider is set to “none” in Settings → AI." : "None reported now — the next run will use the configured provider."}</p>
            )}
          </div>
          <div>
            <p className="font-medium">What still works</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted">
              <li>The Market Feed: collection, deduplication, factual summaries and source links.</li>
              <li>Emerging themes from deterministic theme tracking (independent developments per theme).</li>
              <li>The company watchlist and company timelines.</li>
              <li>Creating opportunities manually from signals and recording evidence and decisions.</li>
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

export function ExecutiveSummary({ points, signals }: { points: Briefing["executive_summary"]; signals: Record<string, SignalRef> }) {
  return (
    <section aria-labelledby="exec-title">
      <SectionHeader id="exec-title" title="Executive summary" kicker="What you need to know"><AiLabel /></SectionHeader>
      {points.length === 0 ? (
        <p className="text-sm text-muted">No executive summary points for this briefing. Points are only written when they are supported by at least one collected signal.</p>
      ) : (
        <ol className="space-y-6">
          {points.slice(0, 5).map((p, i) => (
            <li key={i} className="grid gap-3 sm:grid-cols-[2rem_1fr]">
              <span className="text-2xl font-semibold tabular-nums text-brand" aria-hidden>{i + 1}</span>
              <div className="space-y-3">
                <p className="text-[15px] font-medium leading-snug">{p.what_changed}</p>
                <div className="grid gap-4 md:grid-cols-2">
                  <Field label="Why it is important">{p.why_important}</Field>
                  <Field label="What to pay attention to">{p.attention}</Field>
                </div>
                <div>
                  <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted">Supporting signals</p>
                  <SignalList ids={p.signal_ids ?? []} signals={signals} empty="Supporting signals are no longer available." />
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function ThreatRadar({ threats, signals }: { threats: ThreatView[]; signals: Record<string, SignalRef> }) {
  return (
    <section aria-labelledby="threats-title">
      <SectionHeader id="threats-title" title="Threat radar" kicker="Risks to the business"><AiLabel /></SectionHeader>
      {threats.length === 0 ? (
        <p className="text-sm text-muted">No active threats identified for this briefing.</p>
      ) : (
        <div className="divide-y divide-border">
          {threats.map((t) => (
            <article key={t.id} className="py-4 first:pt-0">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="flex items-center gap-2 font-medium"><AlertTriangle className="size-4 text-amber-600" aria-hidden />{t.title}</h3>
                <div className="flex gap-1.5"><EvidenceBadge level={t.evidence_level} large /><ConfidenceBadge confidence={t.confidence} /></div>
              </div>
              <p className="mt-1.5 text-sm leading-relaxed">{t.description}</p>
              <div className="mt-3 grid gap-4 md:grid-cols-3">
                <Field label="Potential impact">{t.potential_impact}</Field>
                <Field label="Affected business areas">{t.affected_business_areas.length ? t.affected_business_areas.join(", ") : null}</Field>
                <Field label="Recommended investigation">{t.recommended_investigation}</Field>
              </div>
              <details className="mt-3">
                <summary className="cursor-pointer text-sm text-brand-700 dark:text-brand">Supporting evidence ({t.supporting_signal_ids.length})</summary>
                <div className="mt-2"><SignalList ids={t.supporting_signal_ids} signals={signals} /></div>
              </details>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export function Investigations({ items, signals }: { items: Briefing["investigations"]; signals: Record<string, SignalRef> }) {
  return (
    <section aria-labelledby="inv-title">
      <SectionHeader id="inv-title" title="Recommended investigations" kicker="Who to speak to, what to compare"><AiLabel /></SectionHeader>
      {items.length === 0 ? (
        <p className="text-sm text-muted">No specific investigations recommended in this briefing.</p>
      ) : (
        <ul className="space-y-4">
          {items.map((it, i) => (
            <li key={i} className="flex gap-3">
              <Search className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
              <div className="space-y-1.5">
                <p className="font-medium leading-snug">{it.action}</p>
                {it.rationale ? <p className="text-sm text-muted">{it.rationale}</p> : null}
                <SignalList ids={it.signal_ids ?? []} signals={signals} empty="" />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
