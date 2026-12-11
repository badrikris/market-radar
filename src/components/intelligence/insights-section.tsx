"use client";
import { useState } from "react";
import { ChevronDown, ShieldQuestion } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CriticChallenge, InsightView, SignalRef } from "@/lib/intel/queries";
import { cn } from "@/lib/utils";
import { AiLabel, Bullets, ConfidenceBadge, EvidenceBadge, Field, SectionHeader, SourceLink } from "./bits";

const FRAMEWORK: [keyof InsightView["framework"], string][] = [
  ["what_changed", "1. What changed?"],
  ["evidence", "2. What is the evidence?"],
  ["significance", "3. Why is it significant?"],
  ["who_is_affected", "4. Who is affected?"],
  ["emerging_customer_problems", "5. What customer problems may emerge?"],
  ["commercial_implications", "6. What are the commercial implications?"],
  ["uncertainties", "7. What remains uncertain?"],
  ["next_investigation", "8. What should be investigated next?"],
];

export function CriticPanel({ challenge }: { challenge: CriticChallenge | null }) {
  if (!challenge) {
    return <p className="text-sm text-muted">The Critic agent has not reviewed this item yet, so no challenge is available. Treat it with the caution its evidence level implies.</p>;
  }
  return (
    <div className="space-y-3">
      {challenge.speculative ? <p className="text-sm font-medium text-amber-700 dark:text-amber-400">The Critic flagged this as speculation presented as fact.</p> : null}
      <Field label="Alternative interpretations"><Bullets items={challenge.alternative_interpretations} empty="None raised." /></Field>
      <Field label="Hidden assumptions"><Bullets items={challenge.assumptions} empty="None raised." /></Field>
      <Field label="Weak evidence"><Bullets items={challenge.weak_evidence} empty="None raised." /></Field>
      <Field label="Contradictions"><Bullets items={challenge.contradictions} empty="None raised." /></Field>
      <Field label="Unanswered questions"><Bullets items={challenge.unanswered_questions} empty="None raised." /></Field>
      {challenge.commercial_challenge ? <Field label="Commercial challenge">{challenge.commercial_challenge}</Field> : null}
    </div>
  );
}

function InsightCard({ insight, signals }: { insight: InsightView; signals: Record<string, SignalRef> }) {
  const [showSignals, setShowSignals] = useState(false);
  const [showFramework, setShowFramework] = useState(false);
  const [showChallenge, setShowChallenge] = useState(false);
  const support = insight.supporting_signal_ids.map((id) => signals[id]).filter(Boolean);
  return (
    <article id={`insight-${insight.id}`} className="scroll-mt-20 rounded-lg border border-border bg-surface p-5 transition-shadow">
      <div className="flex flex-wrap items-center gap-2">
        <EvidenceBadge level={insight.evidence_level} large />
        <ConfidenceBadge confidence={insight.confidence} />
      </div>
      <h3 className="mt-3 text-base font-semibold leading-snug">{insight.title}</h3>
      <p className="mt-1.5 text-sm leading-relaxed">{insight.explanation}</p>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Field label="Why now">{insight.why_now}</Field>
        <Field label="Affected customers">{insight.affected_customers}</Field>
        <Field label="Implications">{insight.implications}</Field>
        <Field label="Recommended investigation">{insight.recommended_investigation}</Field>
      </div>

      <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
        <Button size="sm" variant="ghost" aria-expanded={showSignals} onClick={() => setShowSignals((v) => !v)}>
          <ChevronDown className={cn("transition-transform", showSignals && "rotate-180")} /> Supporting signals ({support.length})
        </Button>
        <Button size="sm" variant="ghost" aria-expanded={showFramework} onClick={() => setShowFramework((v) => !v)}>
          <ChevronDown className={cn("transition-transform", showFramework && "rotate-180")} /> Insight framework
        </Button>
        <Button size="sm" variant="outline" aria-expanded={showChallenge} onClick={() => setShowChallenge((v) => !v)} className="ml-auto">
          <ShieldQuestion /> Challenge this insight
        </Button>
      </div>
      {showSignals ? (
        <ul className="mt-3 space-y-2">
          {support.length ? support.map((s) => <li key={s.id}><SourceLink signal={s} /></li>) : <li className="text-sm text-muted">Supporting signals are no longer available.</li>}
        </ul>
      ) : null}
      {showFramework ? (
        <dl className="mt-3 grid gap-3 md:grid-cols-2">
          {FRAMEWORK.map(([k, label]) => (
            <div key={k}>
              <dt className="text-xs font-medium text-muted">{label}</dt>
              <dd className="text-sm leading-relaxed">{insight.framework?.[k] || <span className="text-muted">Not answered</span>}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {showChallenge ? (
        <div className="mt-3 rounded-md border border-border bg-surface-2 p-4">
          <p className="mb-2 text-sm font-medium">Critic review</p>
          <CriticPanel challenge={insight.challenge} />
        </div>
      ) : null}
    </article>
  );
}

export function InsightsSection({ insights, signals }: { insights: InsightView[]; signals: Record<string, SignalRef> }) {
  return (
    <section aria-labelledby="insights-title">
      <SectionHeader id="insights-title" title="Top market insights" kicker="Connected across signals"><AiLabel /></SectionHeader>
      {insights.length === 0 ? (
        <p className="text-sm text-muted">No significant insights. Insights are only produced when several signals point to a genuine change, not one per article.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {insights.map((i) => <InsightCard key={i.id} insight={i} signals={signals} />)}
        </div>
      )}
    </section>
  );
}
