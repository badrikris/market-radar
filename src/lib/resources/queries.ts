import type { Db } from "@/lib/db/types";
import { safeExternalHref } from "@/lib/security/url-safety";
import { METHOD_LABEL, SOURCE_TYPE_LABEL as VC_SOURCE_TYPE_LABEL } from "@/lib/value-chain/format";

/**
 * Market sizing resources: every source behind a market size on the value chain page, grouped by segment.
 * Reads the value chain tables (value_chain_segments, market_size_estimates, market_size_sources); never writes.
 */

export const SOURCE_TYPES = ["market_report", "annual_report", "company_filing", "academic_study", "industry_body", "press", "company_website", "internal_estimate"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

/** Shared with the value chain page so both pages use the same words. */
export const SOURCE_TYPE_LABEL: Record<string, string> = { ...VC_SOURCE_TYPE_LABEL, internal_estimate: "TNQ estimate" };
export { METHOD_LABEL };

export interface ResourceSegment {
  code: string;
  name: string;
  kind: "value_chain" | "adjacency";
  direction: string | null;
  sort_order: number;
}

export interface ResourceEstimate {
  id: string;
  segment_code: string;
  low_usd: number | null;
  high_usd: number | null;
  year: number | null;
  scope: string | null;
  method: string | null;
  is_headline: boolean;
  confidence: "low" | "medium" | "high" | null;
  /** e.g. "Global", "US". Null when not recorded. */
  geography?: string | null;
  /** services_spend, end_market, company_revenue, imputed_cost, broader_market. */
  measure?: string | null;
}

export interface ResourceSource {
  id: string;
  estimate_id: string | null;
  segment_code: string;
  title: string;
  publisher: string | null;
  url: string | null;
  published_on: string | null;
  accessed_on: string | null;
  source_type: string;
  quoted_figure: string | null;
  usage_note: string | null;
  /** Free-text date when there is no exact publication date, e.g. "last updated 24 Aug 2026". */
  date_note?: string | null;
  reliability?: "high" | "medium" | "low" | null;
}

export interface ResourceGroup {
  segment: ResourceSegment;
  estimates: ResourceEstimate[];
  sources: (ResourceSource & { estimate: ResourceEstimate | null })[];
  /** Estimates with no source pointing at them. A size without a source should not be shown as fact. */
  unsourcedEstimates: ResourceEstimate[];
}

export interface ResourcesPage {
  /** False until the value chain tables exist (their migration has not been applied). */
  available: boolean;
  /** Tables or columns the page needs but the database lacks. */
  missing: string[];
  groups: ResourceGroup[];
  totals: { sources: number; segmentsWithSources: number; withoutLink: number; internalOnly: number; unsourcedEstimates: number; byType: Record<string, number> };
}

export interface ResourceFilter {
  type?: string | null;
  segment?: string | null;
  q?: string | null;
}

const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
const day = (v: unknown) => (v == null ? null : String(v).slice(0, 10));
const level = (v: unknown) => (v === "low" || v === "medium" || v === "high" ? v : null);
const typeRank = (t: string) => {
  const i = SOURCE_TYPES.indexOf(t as SourceType);
  return i < 0 ? SOURCE_TYPES.length : i;
};
/** The segment a source counts toward: the segment of the estimate it supports, else its own. */
const effectiveSegment = (s: ResourceSource, estById: Map<string, ResourceEstimate>) => (s.estimate_id && estById.get(s.estimate_id)?.segment_code) || s.segment_code;

/** Pure grouping step, kept separate so it can be tested without a database. */
export function groupResources(segments: ResourceSegment[], estimates: ResourceEstimate[], sources: ResourceSource[], filter: ResourceFilter = {}): ResourcesPage {
  const type = filter.type && (SOURCE_TYPES as readonly string[]).includes(filter.type) ? filter.type : null;
  const segment = filter.segment?.trim() || null;
  const q = filter.q?.trim().toLowerCase() || null;
  const estById = new Map(estimates.map((e) => [e.id, e]));
  const sourced = new Set(sources.map((s) => s.estimate_id).filter(Boolean));

  const matches = (s: ResourceSource) =>
    (!type || s.source_type === type) &&
    (!q || [s.title, s.publisher, s.quoted_figure, s.usage_note].some((f) => f?.toLowerCase().includes(q)));

  const ordered = [...segments].sort((a, b) => (a.kind === b.kind ? a.sort_order - b.sort_order || a.code.localeCompare(b.code) : a.kind === "value_chain" ? -1 : 1));
  const groups: ResourceGroup[] = [];
  for (const seg of ordered) {
    if (segment && seg.code !== segment) continue;
    const segEstimates = estimates.filter((e) => e.segment_code === seg.code).sort((a, b) => Number(b.is_headline) - Number(a.is_headline) || (b.year ?? 0) - (a.year ?? 0));
    const segSources = sources
      .filter((s) => effectiveSegment(s, estById) === seg.code && matches(s))
      .map((s) => ({ ...s, estimate: s.estimate_id ? estById.get(s.estimate_id) ?? null : null }))
      .sort((a, b) => typeRank(a.source_type) - typeRank(b.source_type) || (b.published_on ?? "").localeCompare(a.published_on ?? "") || a.title.localeCompare(b.title));
    const unsourcedEstimates = segEstimates.filter((e) => !sourced.has(e.id));
    const filtering = !!(type || q);
    // Hide segments with nothing to show; keep those with unsourced sizes so the gap is visible.
    if (!segSources.length && (filtering || !unsourcedEstimates.length)) continue;
    groups.push({ segment: seg, estimates: segEstimates, sources: segSources, unsourcedEstimates });
  }

  const all = groups.flatMap((g) => g.sources);
  const byType: Record<string, number> = {};
  for (const s of all) byType[s.source_type] = (byType[s.source_type] ?? 0) + 1;
  return {
    available: true,
    missing: [],
    groups,
    totals: {
      sources: all.length,
      segmentsWithSources: groups.filter((g) => g.sources.length).length,
      withoutLink: all.filter((s) => !safeExternalHref(s.url)).length,
      internalOnly: groups.filter((g) => g.sources.length && g.sources.every((s) => s.source_type === "internal_estimate")).length,
      unsourcedEstimates: groups.reduce((n, g) => n + g.unsourcedEstimates.length, 0),
      byType,
    },
  };
}

const REQUIRED: Record<string, string[]> = {
  value_chain_segments: ["code", "name", "kind", "direction", "sort_order"],
  market_size_estimates: ["id", "segment_code", "low_usd", "high_usd", "year", "scope", "method", "is_headline"],
  market_size_sources: ["id", "estimate_id", "segment_code", "title", "publisher", "url", "published_on", "accessed_on", "source_type", "quoted_figure", "usage_note"],
};

const EMPTY_TOTALS: ResourcesPage["totals"] = { sources: 0, segmentsWithSources: 0, withoutLink: 0, internalOnly: 0, unsourcedEstimates: 0, byType: {} };

export interface ResourcesData {
  missing: string[];
  segments: ResourceSegment[];
  estimates: ResourceEstimate[];
  sources: ResourceSource[];
}

/** Loads the raw rows once. Reports missing tables or columns instead of failing. */
export async function loadResources(db: Db): Promise<ResourcesData> {
  const cols = await db.query<{ table_name: string; column_name: string }>(
    "select table_name, column_name from information_schema.columns where table_schema = current_schema() and table_name in ('value_chain_segments','market_size_estimates','market_size_sources')",
  );
  const have = new Set(cols.rows.map((r) => `${r.table_name}.${r.column_name}`));
  const missing = Object.entries(REQUIRED).flatMap(([t, cs]) => cs.filter((c) => !have.has(`${t}.${c}`)).map((c) => `${t}.${c}`));
  if (missing.length) return { missing, segments: [], estimates: [], sources: [] };
  // Only accepted estimates are shown; proposed or rejected sizes and their sources stay off the page.
  const accepted = have.has("market_size_estimates.review_status") ? " where review_status = 'accepted'" : "";
  const opt = (table: string, col: string) => (have.has(`${table}.${col}`) ? col : `null as ${col}`);
  const estExtra = ["confidence", "geography", "measure"].map((c) => opt("market_size_estimates", c)).join(", ");
  const srcExtra = ["date_note", "reliability"].map((c) => opt("market_size_sources", c)).join(", ");
  const [seg, est, src] = await Promise.all([
    db.query<ResourceSegment>("select code, name, kind, direction, sort_order from value_chain_segments"),
    db.query<Record<string, unknown>>(`select id, segment_code, low_usd, high_usd, year, scope, method, is_headline, ${estExtra} from market_size_estimates${accepted}`),
    db.query<Record<string, unknown>>(
      // Dates as text so the server's time zone cannot shift them by a day.
      `select id, estimate_id, segment_code, title, publisher, url, to_char(published_on, 'YYYY-MM-DD') as published_on, to_char(accessed_on, 'YYYY-MM-DD') as accessed_on, source_type, quoted_figure, usage_note, ${srcExtra} from market_size_sources`,
    ),
  ]);
  const estimates: ResourceEstimate[] = est.rows.map((r) => ({
    id: String(r.id),
    segment_code: String(r.segment_code),
    low_usd: num(r.low_usd),
    high_usd: num(r.high_usd),
    year: num(r.year),
    scope: (r.scope as string) ?? null,
    method: (r.method as string) ?? null,
    is_headline: !!r.is_headline,
    confidence: level(r.confidence),
    geography: (r.geography as string) ?? null,
    measure: (r.measure as string) ?? null,
  }));
  const shown = new Set(estimates.map((e) => e.id));
  const sources: ResourceSource[] = src.rows
    .filter((r) => !r.estimate_id || shown.has(String(r.estimate_id)))
    .map((r) => ({
      id: String(r.id),
      estimate_id: r.estimate_id ? String(r.estimate_id) : null,
      segment_code: String(r.segment_code),
      title: String(r.title),
      publisher: (r.publisher as string) ?? null,
      url: (r.url as string) || null,
      published_on: day(r.published_on),
      accessed_on: day(r.accessed_on),
      source_type: String(r.source_type),
      quoted_figure: (r.quoted_figure as string) ?? null,
      usage_note: (r.usage_note as string) ?? null,
      date_note: (r.date_note as string) ?? null,
      reliability: level(r.reliability),
    }));
  return { missing: [], segments: seg.rows.map((s) => ({ ...s, sort_order: Number(s.sort_order) })), estimates, sources };
}

export function resourcesPageFrom(data: ResourcesData, filter: ResourceFilter = {}): ResourcesPage {
  if (data.missing.length) return { available: false, missing: data.missing, groups: [], totals: EMPTY_TOTALS };
  return groupResources(data.segments, data.estimates, data.sources, filter);
}

export async function getResourcesPage(db: Db, filter: ResourceFilter = {}): Promise<ResourcesPage> {
  return resourcesPageFrom(await loadResources(db), filter);
}
