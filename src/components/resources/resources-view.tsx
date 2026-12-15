import Link from "next/link";
import { AlertTriangle, BookOpen, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/states";
import { safeExternalHref } from "@/lib/security/url-safety";
import { formatUsdRange, isStale, MEASURE_LABEL } from "@/lib/value-chain/format";
import {
  METHOD_LABEL,
  SOURCE_TYPE_LABEL,
  SOURCE_TYPES,
  type ResourceEstimate,
  type ResourceFilter,
  type ResourceGroup,
  type ResourceSegment,
  type ResourcesPage,
  type SourceType,
} from "@/lib/resources/queries";

const fmtDay = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : null);
const typeLabel = (t: string) => SOURCE_TYPE_LABEL[t as SourceType] ?? t;

/** "$21.2B (2024) · US · End market · Third-party report · medium confidence" */
function estimateText(e: ResourceEstimate) {
  const size = formatUsdRange(e.low_usd, e.high_usd);
  const where = [e.geography && e.geography !== "Global" ? e.geography : null, e.measure && e.measure !== "services_spend" ? MEASURE_LABEL[e.measure] ?? e.measure : null].filter(Boolean).join(" · ");
  return [
    size ?? "Size not stated",
    e.year ? `(${e.year})` : null,
    where ? `· ${where}` : null,
    e.method ? `· ${METHOD_LABEL[e.method] ?? e.method}` : null,
    e.confidence ? `· ${e.confidence} confidence` : null,
  ]
    .filter(Boolean)
    .join(" ");
}

const selectCls = "h-9 rounded-md border border-border bg-surface px-2 text-sm focus:border-brand focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40";

function Filters({ filter, segmentOptions }: { filter: ResourceFilter; segmentOptions: ResourceSegment[] }) {
  const active = !!(filter.type || filter.segment || filter.q);
  return (
    <form method="get" action="/resources" className="flex flex-wrap items-end gap-3" role="search" aria-label="Filter sources">
      <label className="flex flex-col gap-1 text-xs text-muted">
        Segment
        <select name="segment" defaultValue={filter.segment ?? ""} className={selectCls}>
          <option value="">All segments</option>
          {segmentOptions.map((s) => (
            <option key={s.code} value={s.code}>{s.code} · {s.name}</option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted">
        Source type
        <select name="type" defaultValue={filter.type ?? ""} className={selectCls}>
          <option value="">All types</option>
          {SOURCE_TYPES.map((t) => (
            <option key={t} value={t}>{SOURCE_TYPE_LABEL[t]}</option>
          ))}
        </select>
      </label>
      <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs text-muted">
        Search
        <input name="q" defaultValue={filter.q ?? ""} placeholder="Title, publisher or figure" className={`${selectCls} w-full placeholder:text-muted`} />
      </label>
      <button type="submit" className="h-9 rounded-md bg-brand px-3 text-sm font-medium text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40">Apply</button>
      {active ? <Link href="/resources" className="h-9 px-1 text-sm leading-9 text-muted underline-offset-2 hover:text-fg hover:underline">Clear filters</Link> : null}
    </form>
  );
}

function SourceItem({ s }: { s: ResourceGroup["sources"][number] }) {
  const internal = s.source_type === "internal_estimate";
  // A TNQ working estimate is never shown as an external source, even if a URL was stored with it.
  const href = internal ? null : safeExternalHref(s.url);
  const published = fmtDay(s.published_on);
  const accessed = fmtDay(s.accessed_on);
  const dateText = published ? `Published ${published}` : s.date_note ? s.date_note.charAt(0).toUpperCase() + s.date_note.slice(1) : "Publication date not stated";
  // Age of the figure: the publication year, else the year of the estimate it supports.
  const figureYear = s.published_on ? Number(s.published_on.slice(0, 4)) : s.estimate?.year ?? null;
  const stale = !internal && isStale(figureYear);
  const lowReliability = !internal && s.reliability === "low";
  return (
    <li className="border-t border-border py-4 first:border-t-0">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        {href ? (
          <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-baseline gap-1 font-medium text-fg underline-offset-2 hover:text-brand hover:underline">
            {s.title}
            <ExternalLink className="size-3.5 shrink-0 self-center text-muted" aria-hidden />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        ) : (
          <span className="font-medium">{s.title}</span>
        )}
        <Badge variant={internal || lowReliability ? "warning" : "default"}>
          {typeLabel(s.source_type)}
          {lowReliability ? ", low reliability" : ""}
        </Badge>
        {stale ? <Badge variant="warning">Older than 3 years</Badge> : null}
      </div>
      <p className="mt-1 text-xs text-muted">
        {[s.publisher, dateText, accessed ? `Accessed ${accessed}` : null, href || internal ? null : "No public link"].filter(Boolean).join(" · ")}
      </p>
      <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[9rem_1fr]">
        {s.quoted_figure ? (
          <>
            <dt className="text-muted">Figure quoted</dt>
            <dd>{s.quoted_figure}</dd>
          </>
        ) : null}
        {s.usage_note ? (
          <>
            <dt className="text-muted">How it was used</dt>
            <dd>{s.usage_note}</dd>
          </>
        ) : null}
        {s.estimate ? (
          <>
            <dt className="text-muted">Supports</dt>
            <dd>{estimateText(s.estimate)}{s.estimate.scope ? <span className="text-muted"> · {s.estimate.scope}</span> : null}</dd>
          </>
        ) : null}
      </dl>
      {internal ? <p className="mt-2 text-xs text-muted">TNQ working estimate, not a published source. Treat as a hypothesis until checked against a published figure.</p> : null}
    </li>
  );
}

function Group({ g }: { g: ResourceGroup }) {
  const headline = g.estimates.find((e) => e.is_headline) ?? g.estimates[0] ?? null;
  return (
    <section id={`seg-${g.segment.code}`} aria-labelledby={`seg-${g.segment.code}-h`} className="scroll-mt-20 rounded-lg border border-border bg-surface p-5">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={`seg-${g.segment.code}-h`} className="text-base font-semibold">
          <span className="mr-2 font-mono text-sm text-muted">{g.segment.code}</span>
          {g.segment.name}
          {g.segment.kind === "adjacency" ? <Badge className="ml-2 align-middle">Adjacency</Badge> : null}
        </h2>
        <span className="flex items-baseline gap-3 text-xs text-muted">
          {g.sources.length} {g.sources.length === 1 ? "source" : "sources"}
          <Link href={`/value-chain#${encodeURIComponent(`seg-${g.segment.code}`)}`} className="text-brand-700 underline-offset-2 hover:underline dark:text-brand">View on value chain</Link>
        </span>
      </header>
      {headline ? (
        g.unsourcedEstimates.some((e) => e.id === headline.id) ? (
          <p className="mt-1 text-sm text-muted">Market size: <span className="text-fg">not sourced yet</span></p>
        ) : (
          <p className="mt-1 text-sm text-muted">Market size: <span className="text-fg">{estimateText(headline)}</span>{headline.scope ? ` · ${headline.scope}` : ""}</p>
        )
      ) : null}
      {g.unsourcedEstimates.length ? (
        <p className="mt-3 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50/60 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>No source is listed for {g.unsourcedEstimates.length === 1 ? "this size" : `${g.unsourcedEstimates.length} sizes`}: {g.unsourcedEstimates.map(estimateText).join("; ")}.</span>
        </p>
      ) : null}
      {g.sources.length ? <ul className="mt-2">{g.sources.map((s) => <SourceItem key={s.id} s={s} />)}</ul> : null}
    </section>
  );
}

export function ResourcesView({ data, segmentOptions, filter }: { data: ResourcesPage; segmentOptions: ResourceSegment[]; filter: ResourceFilter }) {
  const t = data.totals;
  const filtering = !!(filter.type || filter.segment || filter.q);
  return (
    <div className="mx-auto max-w-5xl space-y-8 pb-24">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Resources</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          The sources behind each market size on the value chain, grouped by segment. Figures are shown as each source states them. Open a source to check the number yourself.
        </p>
      </div>

      {!data.available ? (
        <EmptyState icon={<BookOpen />} title="Market sizing has not been set up yet">
          The database is missing {data.missing.length === 1 ? "this column" : "these columns"}: <code>{data.missing.slice(0, 6).join(", ")}{data.missing.length > 6 ? ", …" : ""}</code>. Run <code>npm run db:migrate</code> and <code>npm run db:seed</code>, then reload this page.
        </EmptyState>
      ) : (
        <>
          <Filters filter={filter} segmentOptions={segmentOptions} />
          {!filtering ? (
            <p className="text-sm text-muted">
              {t.sources} {t.sources === 1 ? "source" : "sources"} across {t.segmentsWithSources} {t.segmentsWithSources === 1 ? "segment" : "segments"}
              {t.withoutLink ? ` · ${t.withoutLink} without a public link` : ""}
              {t.internalOnly ? ` · ${t.internalOnly} ${t.internalOnly === 1 ? "segment rests" : "segments rest"} on internal estimates only` : ""}
              {t.unsourcedEstimates ? <span className="text-amber-700 dark:text-amber-400"> · {t.unsourcedEstimates} {t.unsourcedEstimates === 1 ? "size has" : "sizes have"} no source</span> : null}
            </p>
          ) : null}
          {data.groups.length > 1 ? (
            <nav aria-label="Segments" className="flex flex-wrap gap-1.5">
              {data.groups.map((g) => (
                <a key={g.segment.code} href={`#${encodeURIComponent(`seg-${g.segment.code}`)}`} className="rounded-md border border-border px-2 py-1 text-xs text-muted hover:border-brand hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40">
                  {g.segment.code} · {g.segment.name}
                </a>
              ))}
            </nav>
          ) : null}
          {data.groups.length ? (
            <div className="space-y-5">{data.groups.map((g) => <Group key={g.segment.code} g={g} />)}</div>
          ) : (
            <EmptyState icon={<BookOpen />} title={filtering ? "No sources match these filters" : "No market sizing sources yet"}>
              {filtering ? "Try another segment or source type, or clear the filters." : "Sources appear here once market sizes are added to the value chain."}
            </EmptyState>
          )}
        </>
      )}
    </div>
  );
}
