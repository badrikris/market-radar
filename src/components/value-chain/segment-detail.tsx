import { ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { VcEstimate, VcPlayer, VcSegment, VcSource } from "@/lib/value-chain/queries";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import Link from "next/link";
import { DIRECTION_LABEL, fmtDate, formatUsdRange, isLowReliabilityReport, isStale, MEASURE_LABEL, METHOD_LABEL, PLAYER_SELECTION_RULE, SOURCE_TYPE_LABEL } from "@/lib/value-chain/format";
import { cn } from "@/lib/utils";

/** Details for one value chain segment or adjacency, shown in the side panel. URLs arrive sanitised (safeExternalHref). */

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
        {s.date_note ? ` · ${s.date_note}` : s.published_on ? ` · published ${fmtDate(s.published_on)}` : ""}
        {s.accessed_on ? ` · checked ${fmtDate(s.accessed_on)}` : ""}
      </span>
      {s.quoted_figure ? <span className="block text-fg">“{s.quoted_figure}”</span> : null}
      {!s.url && s.source_type === "internal_estimate" ? <span className="block text-muted">Internal file, no public link.</span> : null}
    </li>
  );
}

function Estimate({ e, primary }: { e: VcEstimate; primary?: boolean }) {
  const value = formatUsdRange(e.low_usd, e.high_usd);
  const basis = [
    METHOD_LABEL[e.method] ?? e.method,
    e.year ? String(e.year) : "year not stated",
    e.measure !== "services_spend" ? MEASURE_LABEL[e.measure] : null,
    e.geography && e.geography !== "Global" ? `${e.geography} only` : null,
    `${e.confidence} confidence`,
  ].filter(Boolean).join(" · ");
  return (
    <div className={cn("space-y-1.5", !primary && "border-t border-border pt-3")}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className={cn("font-semibold tabular-nums", primary ? "text-3xl" : "text-lg")}>{value ?? "No figure"}</span>
        {isLowReliabilityReport(e.sources) ? <Badge variant="warning" title="Figure from the public summary of a paid market report">Low reliability</Badge> : null}
        {isStale(e.year) ? <Badge variant="warning" title="The figure is more than three years old">Dated</Badge> : null}
      </div>
      <p className="text-xs text-muted">{basis}</p>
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

function PlayerItem({ p }: { p: VcPlayer }) {
  return (
    <li className="text-sm">
      {p.organisation_slug ? (
        <Link href={`/companies/${encodeURIComponent(p.organisation_slug)}`} className="font-medium hover:underline">{p.name}</Link>
      ) : (
        <span className="font-medium">{p.name}</span>
      )}
      <span className="block text-xs text-muted">{p.role}</span>
      {p.source_url ? <ExtLink href={p.source_url} className="text-xs">{p.source_title ?? "Source"}</ExtLink> : p.source_title ? <span className="text-xs text-muted">{p.source_title}</span> : null}
    </li>
  );
}

/** The matrix notes start with "Foothold", "New" or "Added", which the badges already show. */
const notesWithoutStatus = (n: string | null) => (n ?? "").replace(/^(Foothold|New|Added)(;\s*)?/, "").replace(/^./, (c) => c.toUpperCase());

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm">{children}</dd>
    </div>
  );
}

/** Details for one block, in tabs so the first view stays short: overview first, evidence a click away. */
export function SegmentDetail({ s }: { s: VcSegment }) {
  const others = s.estimates.filter((e) => e !== s.headline);
  const size = s.headline ? formatUsdRange(s.headline.low_usd, s.headline.high_usd) : null;
  return (
    <Tabs defaultValue="overview">
      <TabsList aria-label={`${s.code} details`}>
        <TabsTrigger value="overview">Overview</TabsTrigger>
        <TabsTrigger value="size">Market size{s.estimates.length ? ` (${s.estimates.length})` : ""}</TabsTrigger>
        <TabsTrigger value="players">Players ({s.players.length})</TabsTrigger>
        {s.peer_moves.length ? <TabsTrigger value="peers">Peer moves ({s.peer_moves.length})</TabsTrigger> : null}
      </TabsList>

      <TabsContent value="overview" className="space-y-5 pt-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted">
            {DIRECTION_LABEL[s.direction]}
            {s.direction !== "core" ? ` · ${s.steps_from_core} step${s.steps_from_core === 1 ? "" : "s"} from core` : ""}
          </span>
          <span className="flex-1" />
          {s.kind === "adjacency" ? <Badge variant="outline">Adjacent market</Badge> : null}
          {s.foothold ? <Badge variant="success">TNQ foothold</Badge> : <Badge>New for TNQ</Badge>}
        </div>

        <div className="rounded-md border border-border bg-surface-2 p-4">
          <p className="text-xs text-muted">Market size</p>
          {size && s.headline ? (
            <>
              <p className={cn("text-3xl font-semibold tabular-nums", s.headline.measure !== "services_spend" && "text-muted")}>{size}</p>
              <p className="mt-1 text-xs text-muted">
                {[s.headline.method === "our_est" ? "TNQ estimate" : s.headline.sources[0]?.publisher, s.headline.year, s.headline.measure !== "services_spend" ? MEASURE_LABEL[s.headline.measure].toLowerCase() : null, s.headline.geography && s.headline.geography !== "Global" ? `${s.headline.geography} only` : null].filter(Boolean).join(" · ")}
              </p>
              {s.headline.measure !== "services_spend" ? <p className="mt-2 text-xs text-muted">Shown for context, not TNQ&apos;s addressable services spend.</p> : null}
            </>
          ) : (
            <p className="mt-1 text-sm text-muted">{s.sizing_gap}</p>
          )}
        </div>

        <dl className="grid gap-4 sm:grid-cols-3">
          <Fact label="TNQ base">{s.tnq_base ?? "None"}</Fact>
          <Fact label="Fit (right to win, 1–3)">{s.fit ?? "–"}<span className="text-muted">/3</span></Fact>
          <Fact label="Priority = fit × (5 − steps)">{s.priority_score ?? "–"}</Fact>
        </dl>

        {s.players.length ? (
          <div>
            <p className="mb-2 text-xs text-muted">Key players</p>
            <div className="flex flex-wrap gap-1.5">
              {s.players.slice(0, 6).map((p) => <Badge key={p.id} variant="outline" className="py-1 text-xs">{p.name}</Badge>)}
              {s.players.length > 6 ? <span className="text-xs text-muted">+{s.players.length - 6} more in Players</span> : null}
            </div>
          </div>
        ) : null}
        {notesWithoutStatus(s.notes) ? <p className="text-sm text-muted">{notesWithoutStatus(s.notes)}</p> : null}
      </TabsContent>

      <TabsContent value="size" className="space-y-3 pt-4">
        {s.headline ? <Estimate e={s.headline} primary /> : <p className="text-sm text-muted">{s.sizing_gap}</p>}
        {others.length ? (
          <>
            <p className="pt-2 text-xs font-semibold uppercase tracking-wide text-muted">Other figures checked</p>
            {others.map((e) => <Estimate key={e.id} e={e} />)}
          </>
        ) : null}
      </TabsContent>

      <TabsContent value="players" className="pt-4">
        {s.players.length ? <ul className="grid gap-3 sm:grid-cols-2">{s.players.map((p) => <PlayerItem key={p.id} p={p} />)}</ul> : <p className="text-sm text-muted">No players recorded yet.</p>}
        <p className="mt-4 text-xs text-muted">{PLAYER_SELECTION_RULE}</p>
      </TabsContent>

      {s.peer_moves.length ? (
        <TabsContent value="peers" className="pt-4">
          <ul className="space-y-2">
            {s.peer_moves.map((m) => (
              <li key={`${m.company}-${m.period}-${m.move}`} className="text-sm">
                <span className="font-medium">{m.company}</span> <span className="text-muted">({m.period})</span>: {m.how ?? m.move}
                {m.value_marker ? <span className="block text-xs text-muted">{m.value_marker}</span> : null}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">Source: TNQ Adjacency Matrix, Peer Paths sheet.</p>
        </TabsContent>
      ) : null}
    </Tabs>
  );
}
