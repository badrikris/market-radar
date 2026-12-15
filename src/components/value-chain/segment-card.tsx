import { ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { VcEstimate, VcSegment, VcSource } from "@/lib/value-chain/queries";
import Link from "next/link";
import { DIRECTION_LABEL, formatUsdRange, isLowReliabilityReport, isStale, MEASURE_LABEL, METHOD_LABEL, segmentAnchor, SOURCE_TYPE_LABEL } from "@/lib/value-chain/format";
import { cn } from "@/lib/utils";
import { fmtDay } from "@/components/intelligence/bits";

/** Server-rendered card for one value chain segment or adjacency. URLs arrive sanitised (safeExternalHref). */

const CONF_TONE = { high: "success", medium: "brand", low: "warning" } as const;

function ExtLink({ href, children, className }: { href: string | null; children: React.ReactNode; className?: string }) {
  if (!href || !/^https?:\/\//i.test(href)) return <span className={className}>{children}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cn("inline-flex items-baseline gap-1 text-brand-700 hover:underline dark:text-brand", className)}>
      {children}
      <ExternalLink className="size-3 shrink-0 self-center" aria-hidden />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

function SourceLine({ s }: { s: VcSource }) {
  return (
    <li className="text-xs leading-5">
      <ExtLink href={s.url} className={s.url ? "" : "font-medium"}>{s.title}</ExtLink>
      <span className="text-muted">
        {s.publisher ? ` · ${s.publisher}` : ""} · {SOURCE_TYPE_LABEL[s.source_type] ?? s.source_type}
        {s.date_note ? ` · ${s.date_note}` : s.published_on ? ` · published ${fmtDay(s.published_on)}` : ""}
        {s.accessed_on ? ` · checked ${fmtDay(s.accessed_on)}` : ""}
      </span>
      {s.quoted_figure ? <span className="block text-fg">“{s.quoted_figure}”</span> : null}
      {!s.url && s.source_type === "internal_estimate" ? <span className="block text-muted">Internal file, no public link.</span> : null}
    </li>
  );
}

function Estimate({ e, primary }: { e: VcEstimate; primary?: boolean }) {
  const value = formatUsdRange(e.low_usd, e.high_usd);
  return (
    <div className={cn("space-y-1.5", !primary && "border-t border-border pt-3")}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className={cn("font-semibold tabular-nums", primary ? "text-2xl" : "text-base")}>{value ?? "No figure"}</span>
        {e.year ? <span className="text-sm text-muted">{e.year}</span> : <span className="text-sm text-muted">year not stated</span>}
        <Badge variant="outline">{METHOD_LABEL[e.method] ?? e.method}</Badge>
        <Badge variant={CONF_TONE[e.confidence]}>{e.confidence} confidence</Badge>
        {isLowReliabilityReport(e.sources) ? <Badge variant="warning" title="Figure from the public summary of a paid market report">Market report, low reliability</Badge> : null}
        {e.measure !== "services_spend" ? <Badge variant="default">{MEASURE_LABEL[e.measure]}</Badge> : null}
        {e.geography && e.geography !== "Global" ? <Badge variant="default">{e.geography} only</Badge> : null}
        {isStale(e.year) ? <Badge variant="warning" title="The figure is more than three years old">Older than 3 years</Badge> : null}
      </div>
      <p className="text-sm">{e.scope}</p>
      {e.note ? <p className="text-xs text-muted">{e.note}</p> : null}
      {e.sources.length ? (
        <ul className="space-y-1.5 pt-1" aria-label="Sources">
          {e.sources.map((s) => <SourceLine key={s.id} s={s} />)}
        </ul>
      ) : (
        <p className="text-xs text-amber-700 dark:text-amber-400">No source recorded for this figure.</p>
      )}
    </div>
  );
}

export function SegmentCard({ s }: { s: VcSegment }) {
  const others = s.estimates.filter((e) => e !== s.headline);
  return (
    <section id={segmentAnchor(s.code)} aria-labelledby={`${segmentAnchor(s.code)}-title`} className="scroll-mt-20 rounded-lg border border-border bg-surface p-5">
      <header className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <span className="rounded bg-brand-50 px-1.5 py-0.5 font-mono text-xs font-semibold text-brand-700 dark:bg-brand/15 dark:text-brand">{s.code}</span>
        <div className="min-w-0 flex-1">
          <h3 id={`${segmentAnchor(s.code)}-title`} className="font-semibold leading-snug">{s.name}</h3>
          <p className="text-xs text-muted">
            {DIRECTION_LABEL[s.direction]}
            {s.direction !== "core" ? ` · ${s.steps_from_core} step${s.steps_from_core === 1 ? "" : "s"} from core` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {s.kind === "adjacency" ? <Badge variant="outline">Adjacent market</Badge> : null}
          {s.foothold ? <Badge variant="success">Foothold</Badge> : <Badge>New</Badge>}
          {s.fit ? <Badge variant="outline" title="Right to win from TNQ's listed assets (1-3), team judgement">Fit {s.fit}/3</Badge> : null}
          {s.priority_score !== null ? <Badge variant="outline" title="Fit × (5 − steps from core)">Priority {s.priority_score}</Badge> : null}
        </div>
      </header>

      {s.description ? <p className="mt-3 text-sm text-muted">{s.description}</p> : null}

      <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div>
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Market size</h4>
          {s.headline && s.headline.measure !== "services_spend" ? (
            <p className="mb-2 text-xs text-muted">
              {s.kind === "adjacency" ? "Not sized in the TNQ matrix. " : ""}Shown for context: {MEASURE_LABEL[s.headline.measure].toLowerCase()}{s.headline.geography && s.headline.geography !== "Global" ? `, ${s.headline.geography} only` : ""}, not TNQ&apos;s addressable services spend.
            </p>
          ) : null}
          {s.headline ? <Estimate e={s.headline} primary /> : <p className="text-sm text-muted">{s.sizing_gap}</p>}
          {others.length ? (
            <details className="mt-3 group">
              <summary className="cursor-pointer text-sm text-brand-700 hover:underline dark:text-brand">
                {others.length} other figure{others.length === 1 ? "" : "s"} checked
              </summary>
              <div className="mt-3 space-y-3">{others.map((e) => <Estimate key={e.id} e={e} />)}</div>
            </details>
          ) : null}
        </div>
        <div>
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Key players</h4>
          {s.players.length ? (
            <ul className="space-y-2">
              {s.players.map((p) => (
                <li key={p.id} className="text-sm">
                  {p.organisation_slug ? (
                    <Link href={`/companies/${encodeURIComponent(p.organisation_slug)}`} className="font-medium hover:underline">{p.name}</Link>
                  ) : (
                    <span className="font-medium">{p.name}</span>
                  )}
                  <span className="block text-xs text-muted">{p.role}</span>
                  {p.source_url ? <ExtLink href={p.source_url} className="text-xs">{p.source_title ?? "Source"}</ExtLink> : p.source_title ? <span className="text-xs text-muted">{p.source_title}</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No players recorded yet.</p>
          )}
        </div>
      </div>

      {(s.tnq_base || s.notes || s.peer_moves.length) ? (
        <div className="mt-5 grid gap-4 border-t border-border pt-4 text-sm sm:grid-cols-2">
          <div className="space-y-1">
            {s.tnq_base ? <p><span className="text-muted">TNQ base: </span>{s.tnq_base}</p> : null}
            {s.notes ? <p><span className="text-muted">Notes: </span>{s.notes}</p> : null}
            {s.fit && s.priority_score !== null ? (
              <p className="text-xs text-muted">Fit {s.fit}/3 is TNQ&apos;s right to win from its listed assets (team judgement). Priority {s.priority_score} = fit × (5 − steps from core).</p>
            ) : null}
          </div>
          {s.peer_moves.length ? (
            <div>
              <p className="text-muted">Peer moves into this code</p>
              <ul className="mt-1 space-y-1">
                {s.peer_moves.map((m) => (
                  <li key={`${m.company}-${m.period}-${m.move}`} className="text-xs">
                    <span className="font-medium">{m.company}</span> ({m.period}): {m.how ?? m.move}
                    {m.value_marker ? <span className="text-muted"> · {m.value_marker}</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
