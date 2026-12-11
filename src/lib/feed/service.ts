import type { Db } from "@/lib/db/types";
import { getSetting } from "@/lib/repo/settings";
import { THEMES } from "@/lib/config/taxonomy";
import { fromPgVector, toPgVector } from "@/lib/ai/embeddings";
import { decayedWeight, featureKeys, INTERACTION_DELTAS, rankFeed, updateWeight, type Candidate, type UserProfile, type UserSignalState } from "./recommend";

export type FeedTab = "for_you" | "latest" | "following" | "saved" | "archive";

export interface FeedFilters {
  q?: string;
  organisation?: string;
  source?: string;
  category?: string;
  theme?: string;
  technology?: string;
  stage?: string;
  industry?: string;
  importance?: "high" | "medium";
  status?: "unread" | "opened" | "read" | "dismissed";
  saved?: boolean;
  publishedFrom?: string;
  publishedTo?: string;
  discoveredFrom?: string;
  discoveredTo?: string;
}

const PAGE = 20;

// ───────────────────────────── Loading ─────────────────────────────

const CANDIDATE_COLUMNS = `s.id, s.event_id, s.organisations, s.themes, s.technologies, s.tnq_products, s.value_chain_stages, s.category, s.content_type,
  s.source_name, s.is_adjacent, s.industry, s.relevance_score, s.impact_score, s.novelty_score, s.source_reliability, s.publication_date, s.discovered_at,
  s.version, e.version as event_version, s.last_material_change, s.related_opportunity_ids`;

interface CandRow {
  id: string; event_id: string; organisations: string[]; themes: string[]; technologies: string[]; tnq_products: string[]; value_chain_stages: string[];
  category: string; content_type: string; source_name: string; is_adjacent: boolean; industry: string; relevance_score: number; impact_score: number;
  novelty_score: number; source_reliability: string; publication_date: string | null; discovered_at: string; version: number; event_version: number;
  last_material_change: string | null; related_opportunity_ids: string[]; embedding?: string | null;
}

function toCandidate(r: CandRow): Candidate {
  return {
    id: r.id, eventId: r.event_id, organisations: r.organisations, themes: r.themes, technologies: r.technologies, tnqProducts: r.tnq_products,
    stages: r.value_chain_stages, category: r.category, contentType: r.content_type, sourceName: r.source_name, isAdjacent: r.is_adjacent,
    publishingRelevant: r.industry === "scholarly_publishing", relevance: r.relevance_score ?? 2, impact: r.impact_score ?? 2, novelty: r.novelty_score ?? 3,
    reliability: r.source_reliability, publishedAt: r.publication_date ? new Date(r.publication_date) : null, discoveredAt: new Date(r.discovered_at),
    version: r.version, eventVersion: r.event_version, lastMaterialChange: r.last_material_change, relatedOpportunityIds: r.related_opportunity_ids,
    embedding: r.embedding ? fromPgVector(r.embedding) : null,
  };
}

/** Stage 1: candidate retrieval — recent signals, older high-impact ones, material updates, and items tied to opportunities. */
async function loadCandidates(db: Db, now: Date, withEmbeddings: boolean): Promise<Candidate[]> {
  const rows = (await db.query<CandRow>(
    `select ${CANDIDATE_COLUMNS}${withEmbeddings ? ", s.embedding::text as embedding" : ""}
       from market_signals s join market_events e on e.id = s.event_id
      where s.discovered_at > $1::timestamptz - interval '21 days'
         or (s.discovered_at > $1::timestamptz - interval '120 days' and (s.impact_score >= 4 or s.content_type = 'regulatory' or cardinality(s.related_opportunity_ids) > 0))
         or s.updated_at > $1::timestamptz - interval '7 days'
      order by s.overall_score desc
      limit 1500`,
    [now.toISOString()],
  )).rows;
  return rows.map(toCandidate);
}

interface StateRow {
  signal_id: string; event_id: string; reading_status: UserSignalState["readingStatus"]; archived_at: string | null; dismissed: boolean; saved: boolean;
  last_consumed_signal_version: number | null; last_consumed_event_version: number | null;
}

async function loadStates(db: Db, userId: string) {
  const rows = (await db.query<StateRow>("select signal_id, event_id, reading_status, archived_at, dismissed, saved, last_consumed_signal_version, last_consumed_event_version from user_signal_states where user_id = $1", [userId])).rows;
  const states = new Map<string, UserSignalState>();
  const eventStates = new Map<string, UserSignalState[]>();
  for (const r of rows) {
    const s: UserSignalState = { signalId: r.signal_id, eventId: r.event_id, readingStatus: r.reading_status, archivedAt: r.archived_at ? new Date(r.archived_at) : null, dismissed: r.dismissed, saved: r.saved, lastConsumedSignalVersion: r.last_consumed_signal_version, lastConsumedEventVersion: r.last_consumed_event_version };
    states.set(r.signal_id, s);
    eventStates.set(r.event_id, [...(eventStates.get(r.event_id) ?? []), s]);
  }
  return { states, eventStates };
}

export async function loadProfile(db: Db, userId: string, now = new Date()): Promise<UserProfile> {
  const [interests, prefs, user, savedOpps] = await Promise.all([
    db.query<{ kind: string; value: string; origin: string; weight: number; updated_at: string }>("select kind, value, origin, weight, updated_at from user_interests where user_id = $1", [userId]),
    db.query<{ exploration_level: number; blocked_sources: string[] }>("select exploration_level, blocked_sources from user_preferences where user_id = $1", [userId]),
    db.query<{ assigned_products: string[] }>("select assigned_products from users where id = $1", [userId]),
    db.query<{ opportunity_id: string }>("select opportunity_id from saved_opportunities where user_id = $1", [userId]),
  ]);
  const follows = { organisation: new Set<string>(), theme: new Set<string>(), technology: new Set<string>(), product: new Set<string>(user.rows[0]?.assigned_products ?? []) };
  const behaviour = new Map<string, number>();
  for (const i of interests.rows) {
    if (i.origin === "explicit") {
      if (i.kind in follows) follows[i.kind as keyof typeof follows].add(i.value);
    } else {
      const w = decayedWeight(Number(i.weight), new Date(i.updated_at), now);
      if (Math.abs(w) > 0.01) behaviour.set(`${i.kind}:${i.value}`, w);
    }
  }
  // Semantic profile: centroid of signals the user saved or asked for more of.
  const liked = (await db.query<{ embedding: string }>(
    `select s.embedding::text as embedding from user_signal_states u join market_signals s on s.id = u.signal_id
      where u.user_id = $1 and (u.saved or u.feedback = 'more') and s.embedding is not null order by u.updated_at desc limit 30`, [userId])).rows;
  let centroid: number[] | null = null;
  if (liked.length >= 2) {
    const vs = liked.map((l) => fromPgVector(l.embedding)!);
    centroid = vs[0].map((_, k) => vs.reduce((a, v) => a + v[k], 0) / vs.length);
  }
  const themeLabels: Record<string, string> = Object.fromEntries(Object.entries(THEMES).map(([k, v]) => [k, v.name]));
  for (const t of (await db.query<{ slug: string; name: string }>("select slug, name from themes")).rows) themeLabels[t.slug] = t.name;
  return {
    follows, behaviour, savedOpportunityIds: new Set(savedOpps.rows.map((r) => r.opportunity_id)),
    blockedSources: new Set(prefs.rows[0]?.blocked_sources ?? []), explorationLevel: Number(prefs.rows[0]?.exploration_level ?? 0.5),
    interestCentroid: centroid, themeLabels,
  };
}

// ───────────────────────────── Feed sessions (stable order) ─────────────────────────────

interface Ranked { id: string; reason: string; bucket: string; updated: boolean; score?: number }

async function buildRanking(db: Db, userId: string, tab: FeedTab, now: Date): Promise<Ranked[]> {
  const { states, eventStates } = await loadStates(db, userId);
  const profile = await loadProfile(db, userId, now);
  const candidates = await loadCandidates(db, now, tab === "for_you");
  if (tab === "for_you") {
    const [weights, mix, ctx] = await Promise.all([getSetting(db, "ranking_weights"), getSetting(db, "feed_mix"), getSetting(db, "org_context")]);
    return rankFeed({ candidates, states, eventStates, profile, weights, mix, now, orgName: ctx.companyName }).map((r) => ({ id: r.id, reason: r.reason, bucket: r.bucket, updated: r.updated, score: r.score }));
  }
  // Latest and Following: same consumption filter, no personal ranking.
  const { eligibility } = await import("./recommend");
  const out: (Ranked & { t: number })[] = [];
  for (const c of candidates) {
    const el = eligibility(c, states.get(c.id), eventStates.get(c.eventId) ?? [], profile);
    if (!el.eligible) continue;
    if (tab === "following") {
      const f = profile.follows;
      const hit = c.organisations.find((o) => f.organisation.has(o)) ?? c.themes.find((t) => f.theme.has(t)) ?? c.technologies.find((t) => f.technology.has(t)) ?? c.tnqProducts.find((p) => f.product.has(p));
      if (!hit) continue;
      const reason = f.organisation.has(hit) ? `Because you follow ${hit}.` : f.product.has(hit) ? `Relevant to ${hit}.` : `Relevant to your interest in ${(profile.themeLabels?.[hit] ?? hit).toLowerCase()}.`;
      out.push({ id: c.id, reason: el.resurfaced ? "New development since you last read about this." : reason, bucket: "interest", updated: el.resurfaced, t: (c.publishedAt ?? c.discoveredAt).getTime() });
    } else {
      out.push({ id: c.id, reason: el.resurfaced ? "New development since you last read about this." : "", bucket: "latest", updated: el.resurfaced, t: (c.publishedAt ?? c.discoveredAt).getTime() });
    }
  }
  return out.sort((a, b) => b.t - a.t || a.id.localeCompare(b.id)).map(({ t: _t, ...r }) => r);
}

/** Stage 8: a session snapshot keeps the order stable while the user browses. */
export async function createFeedSession(db: Db, userId: string, tab: FeedTab, now = new Date()) {
  const ranked = await buildRanking(db, userId, tab, now);
  const r = await db.query<{ id: string; snapshot_at: string }>("insert into feed_sessions(user_id, tab, ranked, snapshot_at) values ($1,$2,$3,$4) returning id, snapshot_at", [userId, tab, JSON.stringify(ranked), now.toISOString()]);
  await db.query("delete from feed_sessions where user_id = $1 and created_at < now() - interval '2 days'", [userId]);
  return { sessionId: r.rows[0].id, snapshotAt: r.rows[0].snapshot_at, total: ranked.length };
}

export interface FeedCard {
  id: string;
  eventId: string;
  headline: string;
  originalHeadline: string;
  factualSummary: string;
  whyItMatters: string | null;
  whatChanged: string | null;
  implications: string | null;
  interpretationSource: string;
  category: string;
  contentType: string;
  organisations: string[];
  themes: string[];
  technologies: string[];
  tnqProducts: string[];
  stages: string[];
  sourceName: string;
  sourceUrl: string;
  sourceFavicon: string | null;
  publishedAt: string | null;
  eventDate: string | null;
  discoveredAt: string;
  thumbnailUrl: string | null;
  thumbnailAlt: string | null;
  thumbnailAttribution: string | null;
  relatedSources: { url: string; name: string; published_at: string | null; syndicated?: boolean }[];
  supportingEvidence: unknown;
  overallScore: number;
  evidenceStrength: number | null;
  sourceReliability: string;
  isFeatured: boolean;
  isAdjacent: boolean;
  version: number;
  lastMaterialChange: string | null;
  thinkFurther: string[] | null;
  relatedOpportunityIds: string[];
  // user state
  readingStatus: string;
  saved: boolean;
  archived: boolean;
  feedback: string | null;
  reason: string;
  updated: boolean;
  previousVersion: number | null;
}

const CARD_SQL = `
  select s.id, s.event_id, coalesce(s.curated_headline, s.original_headline) as headline, s.original_headline, s.factual_summary, s.why_it_matters, s.what_changed,
         s.potential_implications, s.interpretation_source, s.category, s.content_type, s.organisations, s.themes, s.technologies, s.tnq_products, s.value_chain_stages,
         s.source_name, s.source_url, s.source_favicon, s.publication_date, s.event_date, s.discovered_at, s.thumbnail_url, s.thumbnail_alt, s.thumbnail_attribution,
         s.related_source_urls, s.supporting_evidence, s.overall_score, s.evidence_strength, s.source_reliability, s.is_featured, s.is_adjacent, s.version,
         s.last_material_change, s.think_further, s.related_opportunity_ids,
         coalesce(u.reading_status, 'unread') as reading_status, coalesce(u.saved, false) as saved, u.archived_at is not null as archived, u.feedback,
         u.last_consumed_signal_version
    from market_signals s left join user_signal_states u on u.signal_id = s.id and u.user_id = $1`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toCard(r: any, meta?: { reason?: string; updated?: boolean }): FeedCard {
  return {
    id: r.id, eventId: r.event_id, headline: r.headline, originalHeadline: r.original_headline, factualSummary: r.factual_summary, whyItMatters: r.why_it_matters,
    whatChanged: r.what_changed, implications: r.potential_implications, interpretationSource: r.interpretation_source, category: r.category, contentType: r.content_type,
    organisations: r.organisations, themes: r.themes, technologies: r.technologies, tnqProducts: r.tnq_products, stages: r.value_chain_stages, sourceName: r.source_name,
    sourceUrl: r.source_url, sourceFavicon: r.source_favicon, publishedAt: iso(r.publication_date), eventDate: iso(r.event_date), discoveredAt: iso(r.discovered_at)!,
    thumbnailUrl: r.thumbnail_url, thumbnailAlt: r.thumbnail_alt, thumbnailAttribution: r.thumbnail_attribution, relatedSources: r.related_source_urls ?? [],
    supportingEvidence: r.supporting_evidence, overallScore: Number(r.overall_score), evidenceStrength: r.evidence_strength, sourceReliability: r.source_reliability,
    isFeatured: r.is_featured, isAdjacent: r.is_adjacent, version: r.version, lastMaterialChange: r.last_material_change, thinkFurther: r.think_further,
    relatedOpportunityIds: r.related_opportunity_ids ?? [], readingStatus: r.reading_status, saved: r.saved, archived: r.archived, feedback: r.feedback,
    reason: meta?.reason ?? "", updated: meta?.updated ?? false, previousVersion: r.last_consumed_signal_version ?? null,
  };
}

const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());

/** Pages through a session snapshot, skipping items the user archived since the snapshot. */
export async function feedPage(db: Db, userId: string, sessionId: string, offset: number, limit = PAGE) {
  const s = (await db.query<{ ranked: Ranked[]; tab: string; snapshot_at: string }>("select ranked, tab, snapshot_at from feed_sessions where id = $1 and user_id = $2", [sessionId, userId])).rows[0];
  if (!s) return null;
  const items: FeedCard[] = [];
  let cursor = offset;
  while (items.length < limit && cursor < s.ranked.length) {
    const slice = s.ranked.slice(cursor, cursor + limit * 2);
    cursor += slice.length;
    const rows = (await db.query(`${CARD_SQL} where s.id = any($2::uuid[])`, [userId, slice.map((x) => x.id)])).rows as { id: string; archived: boolean; reading_status: string }[];
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const x of slice) {
      const r = byId.get(x.id);
      if (!r) continue;
      if (r.archived && !x.updated) continue; // consumed during this session
      if (r.reading_status === "dismissed") continue;
      items.push(toCard(r, x));
      if (items.length >= limit) {
        cursor = s.ranked.indexOf(x) + 1;
        break;
      }
    }
  }
  return { items, nextOffset: cursor < s.ranked.length ? cursor : null, total: s.ranked.length, snapshotAt: s.snapshot_at, tab: s.tab };
}

/** "New signals available": eligible signals discovered after the session snapshot. */
export async function newSignalCount(db: Db, userId: string, since: string) {
  const r = await db.query<{ n: number }>(
    `select count(*)::int as n from market_signals s
      where s.discovered_at > $2 and not exists (select 1 from user_signal_states u where u.user_id = $1 and u.signal_id = s.id and (u.archived_at is not null or u.dismissed))
        and not (s.source_name = any(coalesce((select blocked_sources from user_preferences where user_id = $1), '{}')))`,
    [userId, since],
  );
  return r.rows[0].n;
}

export async function unreadCount(db: Db, userId: string) {
  const r = await db.query<{ n: number }>(
    `select count(*)::int as n from market_signals s
      where s.discovered_at > now() - interval '21 days'
        and not exists (select 1 from user_signal_states u where u.user_id = $1 and u.signal_id = s.id and (u.archived_at is not null or u.dismissed or u.reading_status <> 'unread'))
        and not exists (select 1 from user_signal_states u2 join market_events e on e.id = u2.event_id where u2.user_id = $1 and u2.event_id = s.event_id and u2.signal_id <> s.id and u2.last_consumed_event_version >= e.version)
        and not (s.source_name = any(coalesce((select blocked_sources from user_preferences where user_id = $1), '{}')))`,
    [userId],
  );
  return r.rows[0].n;
}

// ───────────────────────────── Saved, archive, search ─────────────────────────────

function filterSql(f: FeedFilters, params: unknown[]) {
  const where: string[] = [];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    where.push(sql.replace("$?", `$${params.length}`));
  };
  if (f.organisation) add("$? = any(s.organisations)", f.organisation);
  if (f.source) add("s.source_name = $?", f.source);
  if (f.category) add("s.category = $?", f.category);
  if (f.theme) add("$? = any(s.themes)", f.theme);
  if (f.technology) add("$? = any(s.technologies)", f.technology);
  if (f.stage) add("$? = any(s.value_chain_stages)", f.stage);
  if (f.industry) add("s.industry = $?", f.industry);
  if (f.importance === "high") where.push("s.overall_score >= 60");
  if (f.importance === "medium") where.push("s.overall_score >= 40");
  if (f.status) add("coalesce(u.reading_status, 'unread') = $?", f.status);
  if (f.saved) where.push("coalesce(u.saved, false)");
  if (f.publishedFrom) add("s.publication_date >= $?::timestamptz", f.publishedFrom);
  if (f.publishedTo) add("s.publication_date <= $?::timestamptz", f.publishedTo);
  if (f.discoveredFrom) add("s.discovered_at >= $?::timestamptz", f.discoveredFrom);
  if (f.discoveredTo) add("s.discovered_at <= $?::timestamptz", f.discoveredTo);
  return where;
}

/** Keyset pagination (cursor = "<timestamp>|<id>") for the Saved and Archive tabs and search. */
export async function listTab(db: Db, userId: string, tab: "saved" | "archive", filters: FeedFilters, cursor: string | null, limit = PAGE) {
  const params: unknown[] = [userId];
  const where = filterSql(filters, params);
  const sortCol = tab === "saved" ? "u.saved_at" : "coalesce(u.archived_at, u.opened_at, u.updated_at)";
  where.push(tab === "saved" ? "u.saved" : "(u.archived_at is not null or u.reading_status <> 'unread' or u.dismissed)");
  if (filters.q) {
    params.push(filters.q);
    where.push(`s.search @@ websearch_to_tsquery('english', $${params.length})`);
  }
  if (cursor) {
    const [t, id] = cursor.split("|");
    params.push(t, id);
    where.push(`(${sortCol}, s.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
  }
  params.push(limit + 1);
  const sql = CARD_SQL.replace("left join user_signal_states", "join user_signal_states").replace("\n    from market_signals s", `, ${sortCol} as sort_t\n    from market_signals s`);
  const rows = (await db.query<Record<string, unknown>>(`${sql} where ${where.join(" and ")} order by ${sortCol} desc, s.id desc limit $${params.length}`, params)).rows;
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const next = rows.length > limit && last ? `${new Date(last.sort_t as string).toISOString()}|${last.id}` : null;
  return { items: page.map((r) => toCard(r)), nextCursor: next };
}

/** Full-text + semantic search across unread and archived content, with associated insights. */
export async function searchSignals(db: Db, userId: string, q: string, filters: FeedFilters, embedQuery: ((t: string) => Promise<number[]>) | null, limit = 30) {
  const params: unknown[] = [userId];
  const where = filterSql(filters, params);
  params.push(q);
  const qi = params.length;
  let semantic = "0";
  if (embedQuery && q.trim()) {
    params.push(toPgVector(await embedQuery(q)));
    semantic = `greatest(0, 1 - (s.embedding <=> $${params.length}::vector))`;
  }
  params.push(limit);
  // Extra ranking columns belong in the select list, before the FROM clause.
  const select = CARD_SQL.replace("\n    from market_signals s", `, ts_rank(s.search, websearch_to_tsquery('english', $${qi})) as lex, ${semantic} as sem\n    from market_signals s`);
  const rows = (await db.query(
    `${select}
      where ${[...where, `(s.search @@ websearch_to_tsquery('english', $${qi}) ${semantic !== "0" ? `or ${semantic} > 0.35` : ""})`].join(" and ")}
      order by (ts_rank(s.search, websearch_to_tsquery('english', $${qi})) * 2 + ${semantic}) desc, s.discovered_at desc limit $${params.length}`,
    params,
  )).rows.map((r) => toCard(r));
  const ids = rows.map((r) => r.id);
  const insights = ids.length
    ? (await db.query<{ id: string; title: string; evidence_level: number }>("select id, title, evidence_level from insights where supporting_signal_ids && $1::uuid[] and status = 'active' order by updated_at desc limit 5", [ids])).rows
    : [];
  return { items: rows, insights };
}

export async function getCard(db: Db, userId: string, signalId: string) {
  const r = (await db.query(`${CARD_SQL} where s.id = $2`, [userId, signalId])).rows[0];
  return r ? toCard(r) : null;
}

// ───────────────────────────── Reading state and actions ─────────────────────────────

type StateSnapshot = {
  reading_status: string; opened_at: string | null; confirmed_read_at: string | null; archived_at: string | null; dismissed: boolean; dismissed_at: string | null;
  last_consumed_event_version: number | null; last_consumed_signal_version: number | null; feedback: string | null;
} | null;

async function snapshot(db: Db, userId: string, signalId: string): Promise<StateSnapshot> {
  const r = await db.query<NonNullable<StateSnapshot>>(
    "select reading_status, opened_at, confirmed_read_at, archived_at, dismissed, dismissed_at, last_consumed_event_version, last_consumed_signal_version, feedback from user_signal_states where user_id = $1 and signal_id = $2",
    [userId, signalId],
  );
  return r.rows[0] ?? null;
}

async function signalMeta(db: Db, signalId: string) {
  const r = await db.query<{ event_id: string; version: number; event_version: number; organisations: string[]; themes: string[]; technologies: string[]; category: string; source_name: string; source_url: string }>(
    "select s.event_id, s.version, e.version as event_version, s.organisations, s.themes, s.technologies, s.category, s.source_name, s.source_url from market_signals s join market_events e on e.id = s.event_id where s.id = $1",
    [signalId],
  );
  if (!r.rows[0]) throw Object.assign(new Error("Signal not found"), { status: 404 });
  return r.rows[0];
}

async function ensureState(db: Db, userId: string, signalId: string, eventId: string) {
  await db.query("insert into user_signal_states(user_id, signal_id, event_id) values ($1,$2,$3) on conflict do nothing", [userId, signalId, eventId]);
}

async function logInteraction(db: Db, userId: string, signalId: string | null, type: string, prev: StateSnapshot, metadata: Record<string, unknown> = {}) {
  const r = await db.query<{ id: string }>("insert into user_interaction_events(user_id, signal_id, type, prev_state, metadata) values ($1,$2,$3,$4,$5) returning id", [userId, signalId, type, prev ? JSON.stringify(prev) : null, JSON.stringify(metadata)]);
  return r.rows[0].id;
}

/** Gradual preference learning from an interaction. Read status is never used as preference. */
export async function learn(db: Db, userId: string, signalId: string, interaction: keyof typeof INTERACTION_DELTAS) {
  const delta = INTERACTION_DELTAS[interaction] ?? 0;
  if (!delta) return;
  const m = await signalMeta(db, signalId);
  const keys = featureKeys({ organisations: m.organisations, themes: m.themes, technologies: m.technologies, category: m.category, sourceName: m.source_name })
    // Positive signals do not raise source preference; sources are only learned negatively or blocked explicitly.
    .filter((k) => !(k.startsWith("source:") && delta > 0));
  const now = new Date();
  for (const key of keys) {
    const [kind, value] = key.split(/:(.*)/s);
    const cur = (await db.query<{ weight: number; updated_at: string }>("select weight, updated_at from user_interests where user_id = $1 and kind = $2 and value = $3 and origin = 'behavioural'", [userId, kind, value])).rows[0];
    const current = cur ? decayedWeight(Number(cur.weight), new Date(cur.updated_at), now) : 0;
    const next = updateWeight(current, delta, keys.length);
    await db.query(
      `insert into user_interests(user_id, kind, value, origin, weight, updated_at) values ($1,$2,$3,'behavioural',$4, now())
       on conflict (user_id, kind, value, origin) do update set weight = excluded.weight, updated_at = now()`,
      [userId, kind, value, next],
    );
  }
}

export type ArchiveMode = "on_open" | "on_mark_read" | "on_confirm";

/**
 * Opening the original: records the open (not a confirmed read), the URL, timestamp and versions
 * consumed, and archives according to the user's preference. Returns an undo token.
 */
export async function recordOpen(db: Db, userId: string, signalId: string, url: string) {
  const m = await signalMeta(db, signalId);
  const prefs = (await db.query<{ archive_mode: ArchiveMode }>("select archive_mode from user_preferences where user_id = $1", [userId])).rows[0];
  const mode = prefs?.archive_mode ?? "on_open";
  const allowedUrls = new Set([m.source_url]);
  const related = (await db.query<{ related_source_urls: { url: string }[] }>("select related_source_urls from market_signals where id = $1", [signalId])).rows[0];
  for (const r of related?.related_source_urls ?? []) allowedUrls.add(r.url);
  const openedUrl = allowedUrls.has(url) ? url : m.source_url;
  return db.tx(async (tx) => {
    const prev = await snapshot(tx, userId, signalId);
    await ensureState(tx, userId, signalId, m.event_id);
    await tx.query(
      `update user_signal_states set
          reading_status = case when reading_status = 'read' then 'read' else 'opened' end,
          opened_at = now(), opened_url = $3, last_impression_at = now(), first_impression_at = coalesce(first_impression_at, now()),
          last_consumed_signal_version = $4, last_consumed_event_version = $5,
          archived_at = case when $6 then coalesce(archived_at, now()) else archived_at end,
          dismissed = false, updated_at = now()
        where user_id = $1 and signal_id = $2`,
      [userId, signalId, openedUrl, m.version, m.event_version, mode === "on_open"],
    );
    const token = await logInteraction(tx, userId, signalId, "open", prev, { url: openedUrl, version: m.version });
    await learn(tx, userId, signalId, "open");
    return { undoToken: token, archived: mode === "on_open", archiveMode: mode, url: openedUrl };
  });
}

export async function markRead(db: Db, userId: string, signalId: string) {
  const m = await signalMeta(db, signalId);
  return db.tx(async (tx) => {
    const prev = await snapshot(tx, userId, signalId);
    await ensureState(tx, userId, signalId, m.event_id);
    await tx.query(
      `update user_signal_states set reading_status = 'read', confirmed_read_at = now(), archived_at = coalesce(archived_at, now()),
          last_consumed_signal_version = $3, last_consumed_event_version = $4, updated_at = now() where user_id = $1 and signal_id = $2`,
      [userId, signalId, m.version, m.event_version],
    );
    return { undoToken: await logInteraction(tx, userId, signalId, "mark_read", prev), archived: true };
  });
}

/** Explicit archive (e.g. after confirming consumption, or bulk archive in catch-up). Reading status is unchanged. */
export async function archiveSignal(db: Db, userId: string, signalId: string) {
  const m = await signalMeta(db, signalId);
  return db.tx(async (tx) => {
    const prev = await snapshot(tx, userId, signalId);
    await ensureState(tx, userId, signalId, m.event_id);
    await tx.query(
      `update user_signal_states set archived_at = coalesce(archived_at, now()), last_consumed_signal_version = $3, last_consumed_event_version = $4, updated_at = now()
        where user_id = $1 and signal_id = $2`,
      [userId, signalId, m.version, m.event_version],
    );
    return { undoToken: await logInteraction(tx, userId, signalId, "archive", prev), archived: true };
  });
}

export async function dismissSignal(db: Db, userId: string, signalId: string) {
  const m = await signalMeta(db, signalId);
  return db.tx(async (tx) => {
    const prev = await snapshot(tx, userId, signalId);
    await ensureState(tx, userId, signalId, m.event_id);
    await tx.query(
      `update user_signal_states set reading_status = 'dismissed', dismissed = true, dismissed_at = now(), archived_at = coalesce(archived_at, now()), feedback = 'not_relevant',
          last_consumed_signal_version = $3, last_consumed_event_version = $4, updated_at = now() where user_id = $1 and signal_id = $2`,
      [userId, signalId, m.version, m.event_version],
    );
    const token = await logInteraction(tx, userId, signalId, "not_relevant", prev);
    await learn(tx, userId, signalId, "not_relevant");
    return { undoToken: token, archived: true };
  });
}

/** Undo restores reading/archive state only; saved status and annotations are untouched. */
export async function undo(db: Db, userId: string, token: string) {
  const ev = (await db.query<{ signal_id: string; prev_state: StateSnapshot; type: string }>("select signal_id, prev_state, type from user_interaction_events where id = $1 and user_id = $2", [token, userId])).rows[0];
  if (!ev?.signal_id) throw Object.assign(new Error("Nothing to undo"), { status: 404 });
  const p = ev.prev_state;
  await db.query(
    `update user_signal_states set reading_status = $3, opened_at = $4, confirmed_read_at = $5, archived_at = $6, dismissed = $7, dismissed_at = $8,
        last_consumed_event_version = $9, last_consumed_signal_version = $10, feedback = $11, updated_at = now()
      where user_id = $1 and signal_id = $2`,
    [userId, ev.signal_id, p?.reading_status ?? "unread", p?.opened_at ?? null, p?.confirmed_read_at ?? null, p?.archived_at ?? null, p?.dismissed ?? false, p?.dismissed_at ?? null,
      p?.last_consumed_event_version ?? null, p?.last_consumed_signal_version ?? null, p?.feedback ?? null],
  );
  await logInteraction(db, userId, ev.signal_id, `undo:${ev.type}`, null);
  return { restored: true, signalId: ev.signal_id };
}

/** Restore an archived signal to the unread feed. Saved status and annotations are kept; history is kept in interaction events. */
export async function restoreSignal(db: Db, userId: string, signalId: string) {
  const m = await signalMeta(db, signalId);
  const prev = await snapshot(db, userId, signalId);
  await ensureState(db, userId, signalId, m.event_id);
  await db.query(
    `update user_signal_states set archived_at = null, dismissed = false, dismissed_at = null, reading_status = 'unread', last_consumed_signal_version = null,
        last_consumed_event_version = null, feedback = case when feedback = 'not_relevant' then null else feedback end, updated_at = now()
      where user_id = $1 and signal_id = $2`,
    [userId, signalId],
  );
  // Other coverage of the same event must not keep the restored item suppressed.
  await db.query("update user_signal_states set last_consumed_event_version = null where user_id = $1 and event_id = $2 and archived_at is null", [userId, m.event_id]);
  return { undoToken: await logInteraction(db, userId, signalId, "restore", prev) };
}

export async function setSaved(db: Db, userId: string, signalId: string, saved: boolean) {
  const m = await signalMeta(db, signalId);
  await ensureState(db, userId, signalId, m.event_id);
  await db.query("update user_signal_states set saved = $3, saved_at = case when $3 then now() else saved_at end, updated_at = now() where user_id = $1 and signal_id = $2", [userId, signalId, saved]);
  await logInteraction(db, userId, signalId, saved ? "save" : "unsave", null);
  if (saved) await learn(db, userId, signalId, "save");
  return { saved };
}

export async function setFeedback(db: Db, userId: string, signalId: string, feedback: "more" | "less") {
  const m = await signalMeta(db, signalId);
  await ensureState(db, userId, signalId, m.event_id);
  await db.query("update user_signal_states set feedback = $3, updated_at = now() where user_id = $1 and signal_id = $2", [userId, signalId, feedback]);
  await logInteraction(db, userId, signalId, feedback === "more" ? "more_like_this" : "less_like_this", null);
  await learn(db, userId, signalId, feedback === "more" ? "more_like_this" : "less_like_this");
  return { feedback };
}

export async function trackInteraction(db: Db, userId: string, signalId: string, type: "expand_intelligence" | "think_further" | "explore_opportunity" | "return_to_saved" | "impression") {
  if (type === "impression") {
    const m = await signalMeta(db, signalId);
    await ensureState(db, userId, signalId, m.event_id);
    await db.query("update user_signal_states set first_impression_at = coalesce(first_impression_at, now()), last_impression_at = now() where user_id = $1 and signal_id = $2", [userId, signalId]);
    return;
  }
  await logInteraction(db, userId, signalId, type, null);
  await learn(db, userId, signalId, type);
}

export async function follow(db: Db, userId: string, kind: "organisation" | "theme" | "technology" | "product", value: string, on: boolean) {
  if (on) await db.query("insert into user_interests(user_id, kind, value, origin, weight) values ($1,$2,$3,'explicit',1) on conflict do nothing", [userId, kind, value]);
  else {
    await db.query("delete from user_interests where user_id = $1 and kind = $2 and value = $3 and origin = 'explicit'", [userId, kind, value]);
    // Unfollowing is a negative signal for the behavioural weight.
    await db.query(
      `insert into user_interests(user_id, kind, value, origin, weight) values ($1,$2,$3,'behavioural',-0.2)
       on conflict (user_id, kind, value, origin) do update set weight = greatest(-1, user_interests.weight - 0.2), updated_at = now()`,
      [userId, kind, value],
    );
  }
  await logInteraction(db, userId, null, on ? `follow:${kind}` : `unfollow:${kind}`, null, { value });
}

export async function blockSource(db: Db, userId: string, source: string, on: boolean) {
  await db.query("insert into user_preferences(user_id) values ($1) on conflict do nothing", [userId]);
  await db.query(
    on
      ? "update user_preferences set blocked_sources = (select array(select distinct unnest(blocked_sources || array[$2]::text[]))), updated_at = now() where user_id = $1"
      : "update user_preferences set blocked_sources = array_remove(blocked_sources, $2), updated_at = now() where user_id = $1",
    [userId, source],
  );
}

/** Resets learned preferences but keeps reading history, saved items and explicit follows. */
export async function resetRecommendations(db: Db, userId: string) {
  await db.query("delete from user_interests where user_id = $1 and origin = 'behavioural'", [userId]);
  await db.query("update user_preferences set recommendations_reset_at = now() where user_id = $1", [userId]);
}

export async function clearReadingHistory(db: Db, userId: string) {
  await db.query("update user_signal_states set reading_status = 'unread', opened_at = null, opened_url = null, confirmed_read_at = null, archived_at = null, dismissed = false, dismissed_at = null, last_consumed_event_version = null, last_consumed_signal_version = null, first_impression_at = null, last_impression_at = null where user_id = $1", [userId]);
  await db.query("delete from user_signal_states where user_id = $1 and not saved and feedback is null", [userId]);
  await db.query("delete from user_interaction_events where user_id = $1", [userId]);
}

// ───────────────────────────── Catch me up ─────────────────────────────

export type CatchUpRange = "since_last_visit" | "24h" | "7d" | "significant" | "followed";

export async function catchUp(db: Db, userId: string, range: CatchUpRange, previousVisitAt: string | null) {
  const now = new Date();
  const since = range === "since_last_visit" && previousVisitAt ? new Date(previousVisitAt) : range === "7d" ? new Date(now.getTime() - 7 * 86_400_000) : new Date(now.getTime() - 86_400_000);
  const ranking = await buildRanking(db, userId, range === "followed" ? "following" : "latest", now);
  const ids = ranking.map((r) => r.id);
  if (!ids.length) return { since: since.toISOString(), groups: [], total: 0 };
  const rows = (await db.query(`${CARD_SQL} where s.id = any($2::uuid[]) and s.discovered_at >= $3 ${range === "significant" ? "and s.overall_score >= 60" : ""} order by s.overall_score desc limit 80`, [userId, ids, range === "significant" || range === "followed" ? new Date(now.getTime() - 7 * 86_400_000).toISOString() : since.toISOString()])).rows.map((r) => toCard(r));
  const labels = (await loadProfile(db, userId)).themeLabels ?? {};
  const groups = new Map<string, FeedCard[]>();
  for (const c of rows) {
    const key = c.themes[0] ?? `category:${c.category}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  return {
    since: since.toISOString(),
    total: rows.length,
    groups: [...groups.entries()]
      .map(([key, items]) => ({ key, label: key.startsWith("category:") ? key.slice(9).replace(/_/g, " ") : labels[key] ?? key.replace(/_/g, " "), items, organisations: [...new Set(items.flatMap((i) => i.organisations))].slice(0, 6) }))
      .sort((a, b) => b.items.length - a.items.length),
  };
}
