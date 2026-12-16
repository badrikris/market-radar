import type { Db } from "@/lib/db/types";
import { getSetting } from "@/lib/repo/settings";
import { resolveAi } from "@/lib/ai/gateway";
import { nextSlot } from "@/lib/pipeline/scheduler";
import { safeExternalHref } from "@/lib/security/url-safety";

/**
 * Read models for briefings, insights, themes and companies (the Market Intelligence page itself was removed). Every query is bounded and uses indexed columns
 * (briefings_date_idx, GIN on market_signals.organisations, primary keys). Results are plain JSON
 * (ISO strings, numbers) so they can be passed straight to client components.
 */

// ───────────────────────── Types (import with `import type` from client components) ─────────────────────────

export interface SignalRef {
  id: string;
  headline: string;
  source_url: string;
  source_name: string;
  publication_date: string | null;
  event_date: string | null;
  category: string;
}

export interface BriefingListItem {
  id: string;
  kind: "initial" | "morning" | "evening" | "manual";
  briefing_date: string;
  status: "complete" | "partial" | "ai_not_configured" | "no_developments";
  created_at: string;
}

export interface Briefing extends BriefingListItem {
  sources_reviewed: number;
  new_signals: number;
  updated_signals: number;
  significant_insights: number;
  run_finished_at: string | null;
  executive_summary: { what_changed: string; why_important: string; attention: string; signal_ids: string[] }[];
  investigations: { action: string; rationale: string; signal_ids: string[] }[];
  pm_questions: string[];
}

export interface CriticChallenge {
  alternative_interpretations?: string[];
  assumptions?: string[];
  weak_evidence?: string[];
  contradictions?: string[];
  unanswered_questions?: string[];
  commercial_challenge?: string | null;
  speculative?: boolean;
}

export interface InsightView {
  id: string;
  title: string;
  explanation: string;
  why_now: string | null;
  supporting_signal_ids: string[];
  affected_customers: string | null;
  implications: string | null;
  framework: Partial<Record<"what_changed" | "evidence" | "significance" | "who_is_affected" | "emerging_customer_problems" | "commercial_implications" | "uncertainties" | "next_investigation", string>>;
  evidence_level: 1 | 2 | 3;
  confidence: "low" | "medium" | "high";
  recommended_investigation: string | null;
  challenge: CriticChallenge | null;
  updated_at: string;
}

export interface ThemeView {
  id: string;
  slug: string;
  name: string;
  description: string;
  organisations: string[];
  independent_developments: number;
  recent_changes: string | null;
  commercial_implications: string | null;
  status: "emerging" | "established" | "fading";
  first_seen_at: string;
  last_seen_at: string;
  supporting_count: number;
  contradicting_count: number;
  supporting: SignalRef[];
  contradicting: SignalRef[];
  weekly: { week: string; developments: number }[];
}

export interface ThreatView {
  id: string;
  title: string;
  description: string;
  supporting_signal_ids: string[];
  potential_impact: string | null;
  affected_business_areas: string[];
  evidence_level: 1 | 2 | 3;
  confidence: "low" | "medium" | "high";
  recommended_investigation: string | null;
}

export type OpportunityStatus = "new" | "exploring" | "validating" | "validated" | "deferred" | "rejected";

export interface OpportunitySummary {
  id: string;
  name: string;
  customer_problem: string;
  why_now: string | null;
  opportunity_type: string;
  target_customers: string[];
  product_relevance: string[];
  status: OpportunityStatus;
  evidence_level: 1 | 2 | 3 | 4;
  scores: Record<string, number | null>;
  score: number | null;
  evidence_coverage: number;
  origin: "agent" | "user";
  owner_name: string | null;
  signal_count: number;
  saved: boolean;
  updated_at: string;
}

export interface WatchlistCompany {
  id: string;
  name: string;
  slug: string;
  org_type: string;
  website: string | null;
  logo_url: string | null;
  strategic_importance: number;
  following: boolean;
  latest: SignalRef | null;
  themes: string[];
}

export interface IntelligencePage {
  briefing: Briefing | null;
  briefings: BriefingListItem[];
  lastSuccessAt: string | null;
  nextRunAt: string | null;
  running: boolean;
  timezone: string;
  ai: { configured: boolean; provider: string; missing: string[] };
  signals: Record<string, SignalRef>;
  insights: InsightView[];
  themes: ThemeView[];
  threats: ThreatView[];
  opportunities: OpportunitySummary[];
  watchlist: WatchlistCompany[];
  pmAnswers: Record<string, string>;
  counts: { signals: number; organisations: number };
}

// ───────────────────────── Helpers ─────────────────────────

/** Converts Dates to ISO strings and numeric strings in known numeric fields to numbers, recursively. */
export function plain<T>(v: T): T {
  if (v instanceof Date) return v.toISOString() as unknown as T;
  if (Array.isArray(v)) return v.map(plain) as unknown as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) as T;
  return v;
}

/** External links leave the server only after safeExternalHref; unsafe ones become "" (rendered as plain text). */
export function safeLinks<T extends { source_url?: string | null; url?: string | null; website?: string | null; logo_url?: string | null }>(r: T): T {
  const out = { ...r };
  if ("source_url" in out) out.source_url = safeExternalHref(out.source_url) ?? "";
  if ("url" in out && out.url != null) out.url = safeExternalHref(out.url);
  if ("website" in out && out.website != null) out.website = safeExternalHref(out.website);
  if ("logo_url" in out && out.logo_url != null) out.logo_url = safeExternalHref(out.logo_url)?.startsWith("https://") ? safeExternalHref(out.logo_url) : null;
  return out;
}

const SIGNAL_REF_SQL = `id, coalesce(curated_headline, original_headline) as headline, source_url, source_name, publication_date, event_date, category`;

export async function loadSignalRefs(db: Db, ids: string[]): Promise<Record<string, SignalRef>> {
  const uniq = [...new Set(ids.filter(Boolean))];
  if (!uniq.length) return {};
  const rows = (await db.query<SignalRef>(`select ${SIGNAL_REF_SQL} from market_signals where id = any($1::uuid[])`, [uniq])).rows;
  return Object.fromEntries(plain(rows).map((r) => [r.id, safeLinks(r)]));
}

// ───────────────────────── Briefings ─────────────────────────

export async function listBriefings(db: Db, limit = 60): Promise<BriefingListItem[]> {
  const rows = (await db.query<BriefingListItem>(
    `select id, kind, to_char(briefing_date, 'YYYY-MM-DD') as briefing_date, status, created_at
       from briefings order by briefing_date desc, created_at desc limit $1`,
    [limit],
  )).rows;
  return plain(rows);
}

export interface BriefingSelector {
  briefingId?: string | null;
  date?: string | null;
  kind?: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getBriefing(db: Db, sel: BriefingSelector = {}): Promise<Briefing | null> {
  const cols = `b.id, b.kind, to_char(b.briefing_date, 'YYYY-MM-DD') as briefing_date, b.status, b.created_at, b.sources_reviewed, b.new_signals,
    b.updated_signals, b.significant_insights, b.executive_summary, b.investigations, b.pm_questions, r.finished_at as run_finished_at`;
  const from = `from briefings b left join agent_runs r on r.id = b.run_id`;
  let row: Briefing | undefined;
  if (sel.briefingId && UUID_RE.test(sel.briefingId)) {
    row = (await db.query<Briefing>(`select ${cols} ${from} where b.id = $1`, [sel.briefingId])).rows[0];
  } else if (sel.date && /^\d{4}-\d{2}-\d{2}$/.test(sel.date)) {
    row = (await db.query<Briefing>(
      `select ${cols} ${from} where b.briefing_date = $1::date order by (b.kind = $2) desc, b.created_at desc limit 1`,
      [sel.date, sel.kind ?? "morning"],
    )).rows[0];
  }
  if (!row) row = (await db.query<Briefing>(`select ${cols} ${from} order by b.briefing_date desc, b.created_at desc limit 1`)).rows[0];
  if (!row) return null;
  const b = plain(row);
  return {
    ...b,
    executive_summary: Array.isArray(b.executive_summary) ? b.executive_summary : [],
    investigations: Array.isArray(b.investigations) ? b.investigations : [],
    pm_questions: Array.isArray(b.pm_questions) ? b.pm_questions.filter((q) => typeof q === "string") : [],
  };
}

// ───────────────────────── Sections ─────────────────────────

/** Insights attached to this briefing first, then other active insights that existed at the time. */
export async function getInsights(db: Db, briefing: Pick<Briefing, "id" | "created_at"> | null, limit = 6): Promise<InsightView[]> {
  const rows = (await db.query<InsightView>(
    `select id, title, explanation, why_now, supporting_signal_ids, affected_customers, implications, framework, evidence_level, confidence,
            recommended_investigation, challenge, updated_at
       from insights
      where status = 'active' and ($1::uuid is null or briefing_id = $1::uuid or created_at <= $2::timestamptz)
      order by (briefing_id is not distinct from $1::uuid) desc, evidence_level desc, updated_at desc
      limit $3`,
    [briefing?.id ?? null, briefing?.created_at ?? new Date().toISOString(), limit],
  )).rows;
  return plain(rows);
}

export async function getThreats(db: Db, briefing: Pick<Briefing, "id" | "created_at"> | null, limit = 6): Promise<ThreatView[]> {
  const rows = (await db.query<ThreatView>(
    `select id, title, description, supporting_signal_ids, potential_impact, affected_business_areas, evidence_level, confidence, recommended_investigation
       from threats
      where status = 'active' and ($1::uuid is null or briefing_id = $1::uuid or created_at <= $2::timestamptz)
      order by (briefing_id is not distinct from $1::uuid) desc, evidence_level desc, created_at desc
      limit $3`,
    [briefing?.id ?? null, briefing?.created_at ?? new Date().toISOString(), limit],
  )).rows;
  return plain(rows);
}

/**
 * Themes with an 8-week series of independent developments (distinct market events per week,
 * by event date), computed in SQL. Article volume is deliberately not used.
 */
export async function getThemes(db: Db, asOf: string = new Date().toISOString(), limit = 8): Promise<ThemeView[]> {
  const themes = plain((await db.query<Omit<ThemeView, "supporting" | "contradicting" | "weekly" | "supporting_count" | "contradicting_count"> & { supporting_count: number; contradicting_count: number }>(
    `select t.id, t.slug, t.name, t.description, t.organisations, t.independent_developments, t.recent_changes, t.commercial_implications, t.status,
            t.first_seen_at, t.last_seen_at,
            (select count(*)::int from theme_signals ts where ts.theme_id = t.id and ts.relation = 'supporting') as supporting_count,
            (select count(*)::int from theme_signals ts where ts.theme_id = t.id and ts.relation = 'contradicting') as contradicting_count
       from themes t
      where t.status <> 'fading'
      order by t.last_seen_at desc, t.independent_developments desc
      limit $1`,
    [limit],
  )).rows);
  if (!themes.length) return [];
  const ids = themes.map((t) => t.id);
  const weekly = plain((await db.query<{ theme_id: string; week: string; developments: number }>(
    `select t.id as theme_id, to_char(w.week_start, 'YYYY-MM-DD') as week, count(distinct s.event_id)::int as developments
       from themes t
       cross join generate_series(date_trunc('week', $2::timestamptz) - interval '7 weeks', date_trunc('week', $2::timestamptz), interval '1 week') as w(week_start)
       left join theme_signals ts on ts.theme_id = t.id and ts.relation = 'supporting'
       left join market_signals s on s.id = ts.signal_id
             and coalesce(s.event_date, s.publication_date, s.discovered_at) >= w.week_start
             and coalesce(s.event_date, s.publication_date, s.discovered_at) < w.week_start + interval '1 week'
      where t.id = any($1::uuid[])
      group by t.id, w.week_start
      order by w.week_start`,
    [ids, asOf],
  )).rows);
  const sigs = plain((await db.query<SignalRef & { theme_id: string; relation: string }>(
    `select x.theme_id, x.relation, x.id, x.headline, x.source_url, x.source_name, x.publication_date, x.event_date, x.category from (
       select ts.theme_id, ts.relation, s.id, coalesce(s.curated_headline, s.original_headline) as headline, s.source_url, s.source_name,
              s.publication_date, s.event_date, s.category,
              row_number() over (partition by ts.theme_id, ts.relation order by coalesce(s.event_date, s.publication_date, s.discovered_at) desc) as rn
         from theme_signals ts join market_signals s on s.id = ts.signal_id
        where ts.theme_id = any($1::uuid[])) x
      where x.rn <= 5`,
    [ids],
  )).rows);
  return themes.map((t) => ({
    ...t,
    weekly: weekly.filter((w) => w.theme_id === t.id).map(({ week, developments }) => ({ week, developments })),
    supporting: sigs.filter((s) => s.theme_id === t.id && s.relation === "supporting").map(stripTheme).map(safeLinks),
    contradicting: sigs.filter((s) => s.theme_id === t.id && s.relation === "contradicting").map(stripTheme).map(safeLinks),
  }));
}

function toRef(s: SignalRef): SignalRef {
  return { id: s.id, headline: s.headline, source_url: s.source_url, source_name: s.source_name, publication_date: s.publication_date, event_date: s.event_date, category: s.category };
}

function stripTheme(s: SignalRef & { theme_id: string; relation: string }): SignalRef {
  return toRef(s);
}

export async function listOpportunities(db: Db, userId: string, limit = 120): Promise<OpportunitySummary[]> {
  const rows = (await db.query<OpportunitySummary>(
    `select o.id, o.name, o.customer_problem, o.why_now, o.opportunity_type, o.target_customers, o.product_relevance, o.status, o.evidence_level,
            o.scores, o.score::float8 as score, o.evidence_coverage::float8 as evidence_coverage, o.origin, u.name as owner_name,
            (select count(*)::int from opportunity_signals os where os.opportunity_id = o.id) as signal_count,
            exists(select 1 from saved_opportunities so where so.opportunity_id = o.id and so.user_id = $1) as saved,
            o.updated_at
       from opportunities o left join users u on u.id = o.owner_id
      order by (o.status in ('rejected','deferred')) asc, o.score desc nulls last, o.updated_at desc
      limit $2`,
    [userId, limit],
  )).rows;
  return plain(rows);
}

export async function getWatchlist(db: Db, userId: string, limit = 30): Promise<WatchlistCompany[]> {
  const rows = (await db.query<Omit<WatchlistCompany, "latest"> & { l_id: string | null; l_headline: string | null; l_url: string | null; l_source: string | null; l_pub: string | null; l_event: string | null; l_cat: string | null }>(
    `select o.id, o.name, o.slug, o.org_type, o.website, o.logo_url, o.strategic_importance,
            exists(select 1 from user_interests ui where ui.user_id = $1 and ui.kind = 'organisation' and ui.value = o.name and ui.origin = 'explicit') as following,
            l.id as l_id, l.headline as l_headline, l.source_url as l_url, l.source_name as l_source, l.publication_date as l_pub, l.event_date as l_event, l.category as l_cat,
            coalesce((select array_agg(th order by n desc) from (
               select th, count(*) as n from market_signals s2 cross join lateral unnest(s2.themes) th
                where s2.organisations @> array[o.name] and s2.discovered_at > now() - interval '90 days'
                group by th order by n desc limit 3) z), '{}') as themes
       from organisations o
       left join lateral (
         select s.id, coalesce(s.curated_headline, s.original_headline) as headline, s.source_url, s.source_name, s.publication_date, s.event_date, s.category
           from market_signals s where s.organisations @> array[o.name]
          order by (s.overall_score >= 50) desc, coalesce(s.event_date, s.publication_date, s.discovered_at) desc limit 1) l on true
      where o.on_watchlist
      order by (l.id is not null) desc, o.strategic_importance desc, coalesce(l.event_date, l.publication_date) desc nulls last, o.name
      limit $2`,
    [userId, limit],
  )).rows;
  return plain(rows).map(({ l_id, l_headline, l_url, l_source, l_pub, l_event, l_cat, ...o }) => ({
    ...safeLinks(o),
    latest: l_id ? safeLinks({ id: l_id, headline: l_headline ?? "", source_url: l_url ?? "", source_name: l_source ?? "", publication_date: l_pub, event_date: l_event, category: l_cat ?? "" }) : null,
  }));
}

/** The user's recorded answers to PM questions (stored as hypotheses with the question as a prefix). */
export const PM_ANSWER_PREFIX = "Q: ";
export function formatPmAnswer(question: string, answer: string) {
  return `${PM_ANSWER_PREFIX}${question.trim()}\nA: ${answer.trim()}`;
}
export function parsePmAnswer(content: string): { question: string; answer: string } | null {
  const m = content.match(/^Q: ([\s\S]*?)\nA: ([\s\S]*)$/);
  return m ? { question: m[1], answer: m[2] } : null;
}

async function getPmAnswers(db: Db, userId: string, questions: string[]): Promise<Record<string, string>> {
  if (!questions.length) return {};
  const rows = (await db.query<{ content: string }>(
    `select content from user_annotations where user_id = $1 and kind = 'hypothesis' and signal_id is null and opportunity_id is null
      and content like 'Q: %' order by updated_at desc limit 200`,
    [userId],
  )).rows;
  const out: Record<string, string> = {};
  for (const r of rows) {
    const p = parsePmAnswer(r.content);
    if (p && questions.includes(p.question) && !(p.question in out)) out[p.question] = p.answer;
  }
  return out;
}

export async function getIntelligencePage(db: Db, userId: string, sel: BriefingSelector = {}, now = new Date()): Promise<IntelligencePage> {
  const [schedule, aiCfg, briefings, briefing] = await Promise.all([getSetting(db, "schedule"), getSetting(db, "ai"), listBriefings(db), getBriefing(db, sel)]);
  const ai = resolveAi(aiCfg).status;
  const last = (await db.query<{ finished_at: string | Date }>("select finished_at from agent_runs where status in ('succeeded','partial') order by finished_at desc nulls last limit 1")).rows[0];
  const running = (await db.query("select 1 from agent_runs where status in ('running','queued') and heartbeat_at > now() - interval '15 minutes' limit 1")).rows.length > 0;
  const [insights, threats, themes, opportunities, watchlist, pmAnswers, counts] = await Promise.all([
    getInsights(db, briefing),
    getThreats(db, briefing),
    getThemes(db, briefing ? new Date(Math.min(now.getTime(), new Date(briefing.created_at).getTime() + 86_400_000)).toISOString() : now.toISOString()),
    listOpportunities(db, userId),
    getWatchlist(db, userId),
    getPmAnswers(db, userId, briefing?.pm_questions ?? []),
    db.query<{ signals: number; organisations: number }>("select (select count(*)::int from market_signals) as signals, (select count(*)::int from organisations where on_watchlist) as organisations"),
  ]);
  const ids = [
    ...(briefing?.executive_summary ?? []).flatMap((p) => p.signal_ids ?? []),
    ...(briefing?.investigations ?? []).flatMap((p) => p.signal_ids ?? []),
    ...insights.flatMap((i) => i.supporting_signal_ids),
    ...threats.flatMap((t) => t.supporting_signal_ids),
  ];
  return {
    briefing,
    briefings,
    lastSuccessAt: last?.finished_at ? new Date(last.finished_at).toISOString() : null,
    nextRunAt: nextSlot(now, schedule)?.scheduledFor.toISOString() ?? null,
    running,
    timezone: schedule.timezone,
    ai: { configured: ai.configured, provider: ai.provider, missing: ai.missing },
    signals: await loadSignalRefs(db, ids),
    insights,
    themes,
    threats,
    opportunities,
    watchlist,
    pmAnswers,
    counts: counts.rows[0],
  };
}

// ───────────────────────── Company intelligence ─────────────────────────

/** When a signal was reported. Event dates can be in the future (an announced conference), so counts and order use this. */
export const REPORTED_AT_SQL = "coalesce(publication_date, discovered_at)";

/** Names a signal may store for an organisation: its name and its aliases (exact match, uses the GIN index). */
export const orgNames = (o: { name: string; aliases?: string[] | null }) => [o.name, ...(o.aliases ?? [])];

export interface CompanyIntel {
  organisation: { id: string; name: string; slug: string; org_type: string; website: string | null; logo_url: string | null; strategic_importance: number; notes: string | null; aliases: string[] };
  following: boolean;
  timeline: (SignalRef & { factual_summary: string; overall_score: number; original_headline: string; ai_written: boolean })[];
  products: SignalRef[];
  financial: SignalRef[];
  partnerships: SignalRef[];
  themes: { slug: string; name: string; n: number }[];
  opportunities: { id: string; name: string; status: OpportunityStatus; evidence_level: number }[];
}

export async function getCompanyIntel(db: Db, userId: string, orgId: string): Promise<CompanyIntel | null> {
  if (!UUID_RE.test(orgId)) return null;
  const org = (await db.query<CompanyIntel["organisation"]>(
    "select id, name, slug, org_type, website, logo_url, strategic_importance, notes, aliases from organisations where id = $1",
    [orgId],
  )).rows[0];
  if (!org) return null;
  const names = orgNames(org);
  const timeline = plain((await db.query<CompanyIntel["timeline"][number]>(
    `select ${SIGNAL_REF_SQL}, factual_summary, overall_score::float8 as overall_score, original_headline, (interpretation_source = 'ai') as ai_written
       from market_signals where organisations && $1::text[]
      order by ${REPORTED_AT_SQL} desc limit 80`,
    [names],
  )).rows).map(safeLinks);
  const pick = (cats: string[]) => timeline.filter((s) => cats.includes(s.category)).map(toRef);
  const following = (await db.query("select 1 from user_interests where user_id = $1 and kind = 'organisation' and value = $2 and origin = 'explicit'", [userId, org.name])).rows.length > 0;
  const themes = (await db.query<{ slug: string; name: string; n: number }>(
    `select th as slug, coalesce(t.name, th) as name, count(*)::int as n
       from market_signals s cross join lateral unnest(s.themes) th left join themes t on t.slug = th
      where s.organisations && $1::text[] group by th, t.name order by n desc limit 6`,
    [names],
  )).rows;
  const opportunities = (await db.query<CompanyIntel["opportunities"][number]>(
    `select distinct o.id, o.name, o.status, o.evidence_level, o.updated_at
       from opportunities o join opportunity_signals os on os.opportunity_id = o.id join market_signals s on s.id = os.signal_id
      where s.organisations && $1::text[]
      order by o.updated_at desc limit 12`,
    [names],
  )).rows.map(({ id, name, status, evidence_level }) => ({ id, name, status, evidence_level }));
  return {
    organisation: safeLinks(plain(org)),
    following,
    timeline,
    products: pick(["product"]),
    financial: pick(["financial", "funding", "acquisition", "pricing"]),
    partnerships: pick(["partnership"]),
    themes,
    opportunities,
  };
}
