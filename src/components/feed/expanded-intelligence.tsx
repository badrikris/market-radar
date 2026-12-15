"use client";
import { useEffect, useState } from "react";
import { CheckCircle2, CircleDashed, ExternalLink, Lightbulb, Compass, History, Sparkles, AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/states";
import { formatDateTime, humanise } from "@/lib/utils";
import { OpportunitySheet } from "@/components/intelligence/opportunity-sheet";
import { useViewer } from "./viewer";
import { api, safeHref, type Evidence, type FeedCard, type SignalDetail } from "./client";

const EVIDENCE_LABEL: Record<string, string> = { supported: "Supported", contradicted: "Contradicted", unverified: "Unverified", partially_supported: "Partly supported" };

function Section({ title, children, tone }: { title: string; children: React.ReactNode; tone?: "ai" }) {
  return (
    <section className="space-y-1.5">
      <h4 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
        {tone === "ai" ? <Sparkles className="size-3 text-brand" aria-hidden /> : null}
        {title}
      </h4>
      {children}
    </section>
  );
}

/** Inline expanded intelligence: facts and AI interpretation are visually and semantically separated. */
export function ExpandedIntelligence({ card, onOpen, onThinkFurther, onExplore }: { card: FeedCard; onOpen: (c: FeedCard, url: string) => void; onThinkFurther: () => void; onExplore: () => void }) {
  const [detail, setDetail] = useState<SignalDetail | null>(null);
  const [error, setError] = useState(false);
  const [opportunityId, setOpportunityId] = useState<string | null>(null);
  const { isAdmin } = useViewer();

  useEffect(() => {
    const ac = new AbortController();
    api<SignalDetail>(`/api/signals/${card.id}`, { signal: ac.signal }).then(setDetail, (e) => (e as Error).name !== "AbortError" && setError(true));
    return () => ac.abort();
  }, [card.id]);

  const ev = (detail?.card.supportingEvidence ?? card.supportingEvidence) as Evidence | null;
  const claims = ev && Array.isArray(ev.claims) ? ev.claims : [];
  const interpretationLabel = card.interpretationSource === "ai" ? "AI interpretation" : "Interpretation (rule-based)";
  const hasInterpretation = card.whatChanged || card.whyItMatters || card.implications;
  const articles = detail?.articles ?? [];
  const alternatives = articles.length
    ? articles.filter((a) => a.url !== card.sourceUrl).map((a) => ({ url: a.url, name: a.source_name, syndicated: a.is_syndicated, published: a.published_at }))
    : card.relatedSources.map((r) => ({ url: r.url, name: r.name, syndicated: !!r.syndicated, published: r.published_at }));

  return (
    <div className="mt-4 grid gap-5 rounded-md border border-border bg-surface-2/50 p-4 text-sm">
      <div className="grid gap-5 md:grid-cols-2">
        <Section title="Facts reported">
          <p className="leading-relaxed text-fg/90">{card.factualSummary}</p>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-muted">
            {card.organisations.length ? (<><dt>Organisations</dt><dd className="text-fg/80">{card.organisations.join(", ")}</dd></>) : null}
            {card.eventDate ? (<><dt>Event date</dt><dd className="text-fg/80">{formatDateTime(card.eventDate)}</dd></>) : null}
            {card.technologies.length ? (<><dt>Technologies</dt><dd className="text-fg/80">{card.technologies.join(", ")}</dd></>) : null}
            {card.stages.length ? (<><dt>Value chain</dt><dd className="text-fg/80">{card.stages.map(humanise).join(", ")}</dd></>) : null}
            {card.tnqProducts.length ? (<><dt>TNQ products</dt><dd className="text-fg/80">{card.tnqProducts.join(", ")}</dd></>) : null}
            <dt>Source reliability</dt><dd className="text-fg/80">{humanise(card.sourceReliability)}{card.evidenceStrength ? ` · evidence strength ${card.evidenceStrength}/5` : ""}</dd>
          </dl>
        </Section>
        <Section title={interpretationLabel} tone="ai">
          {hasInterpretation ? (
            <div className="space-y-2 border-l-2 border-brand/40 pl-3 text-fg/85">
              {card.whatChanged ? <p><span className="font-medium">What changed: </span>{card.whatChanged}</p> : null}
              {card.whyItMatters ? <p><span className="font-medium">Why it matters: </span>{card.whyItMatters}</p> : null}
              {card.implications ? <p><span className="font-medium">Potential implications: </span>{card.implications}</p> : null}
            </div>
          ) : (
            <p className="text-muted">No interpretation is available for this signal. {card.interpretationSource === "none" ? "An AI provider is required to generate one." : ""}</p>
          )}
          <p className="text-xs text-muted">Interpretation may be wrong. Check it against the sources before acting.</p>
        </Section>
      </div>

      {card.updated && card.lastMaterialChange ? (
        <Section title="What’s new since you last read this">
          <p className="text-fg/90">{card.lastMaterialChange}</p>
        </Section>
      ) : null}

      <Section title="Supporting evidence">
        {claims.length ? (
          <ul className="space-y-2">
            {claims.map((c, i) => (
              <li key={i} className="flex gap-2">
                {c.status === "supported" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden /> : c.status === "contradicted" ? <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden /> : <CircleDashed className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />}
                <div className="min-w-0">
                  <p className="text-fg/90">{c.claim} <span className="text-xs text-muted">({EVIDENCE_LABEL[c.status] ?? humanise(c.status)})</span></p>
                  {c.quote ? <blockquote className="mt-1 border-l border-border pl-2 text-xs italic text-muted">“{c.quote}”</blockquote> : null}
                  {c.sources.length ? (
                    <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs">
                      {c.sources.map((s) => {
                        const h = safeHref(s.url);
                        return h ? <a key={h} href={h} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand-700 hover:underline dark:text-brand">{s.name || new URL(h).hostname}<ExternalLink className="size-3" /></a> : null;
                      })}
                    </p>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">No claims have been individually verified yet. The original source is the evidence for this signal.</p>
        )}
        {ev?.contradictions?.length ? <p className="text-xs text-amber-700 dark:text-amber-400">Contradictions noted: {ev.contradictions.join("; ")}</p> : null}
      </Section>

      <Section title="Sources">
        <ul className="space-y-1">
          <li className="flex items-center gap-2">
            {safeHref(card.sourceUrl) ? (
              <a href={safeHref(card.sourceUrl)!} target="_blank" rel="noopener noreferrer" onClick={() => onOpen(card, safeHref(card.sourceUrl)!)} className="inline-flex items-center gap-1 text-brand-700 hover:underline dark:text-brand">
                {card.sourceName}<ExternalLink className="size-3" />
              </a>
            ) : <span>{card.sourceName}</span>}
            <Badge>Primary</Badge>
          </li>
          {alternatives.map((a) => {
            const h = safeHref(a.url);
            if (!h) return null;
            return (
              <li key={h} className="flex flex-wrap items-center gap-2">
                <a href={h} target="_blank" rel="noopener noreferrer" onClick={() => onOpen(card, h)} className="inline-flex items-center gap-1 text-brand-700 hover:underline dark:text-brand">
                  {a.name || new URL(h).hostname}<ExternalLink className="size-3" />
                </a>
                {a.syndicated ? <Badge variant="warning">Syndicated copy</Badge> : null}
                {a.published ? <span className="text-xs text-muted">{formatDateTime(a.published)}</span> : null}
              </li>
            );
          })}
        </ul>
        {alternatives.some((a) => a.syndicated) ? <p className="text-xs text-muted">Syndicated copies repeat one release and do not count as independent corroboration.</p> : null}
      </Section>

      <div className="grid gap-5 md:grid-cols-2">
        <Section title="Version history">
          {!detail && !error ? <Skeleton className="h-4 w-40" /> : null}
          {detail ? (
            <p className="flex items-center gap-1.5 text-xs text-muted">
              <History className="size-3.5" aria-hidden /> Version {card.version}
              {detail.versions.filter((v) => v.material).length ? ` · ${detail.versions.filter((v) => v.material).length} material update(s)` : " · no material updates"}
            </p>
          ) : null}
          {detail?.versions.filter((v) => v.material && v.change_summary).slice(0, 3).map((v) => (
            <p key={v.revision} className="text-xs text-fg/80">v{v.version} · {formatDateTime(v.created_at)} — {v.change_summary}</p>
          ))}
          {error ? <p className="text-xs text-muted">Version history could not be loaded.</p> : null}
        </Section>
        <Section title="Related opportunities">
          {detail?.opportunities.length ? (
            <ul className="space-y-1">
              {detail.opportunities.map((o) => (
                <li key={o.id}><button type="button" onClick={() => setOpportunityId(o.id)} className="text-left text-brand-700 hover:underline dark:text-brand">{o.name}</button> <span className="text-xs text-muted">· {humanise(o.status)}</span></li>
              ))}
            </ul>
          ) : detail ? <p className="text-xs text-muted">Not linked to an opportunity yet.</p> : null}
        </Section>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={onThinkFurther}><Lightbulb /> Think further</Button>
        <Button size="sm" variant="outline" onClick={onExplore}><Compass /> Explore opportunity</Button>
      </div>
      {opportunityId ? <OpportunitySheet id={opportunityId} open onOpenChange={(v) => !v && setOpportunityId(null)} isAdmin={isAdmin} /> : null}
    </div>
  );
}
