/**
 * Layer C: feed relevance evaluation (offline metrics on the For You ranking) and global feed hygiene.
 * Privacy: per-user metrics are computed in memory and only aggregates leave this module.
 * Behaviour-derived aggregates are suppressed for cohorts smaller than MIN_COHORT.
 */
import type { Db } from "@/lib/db/types";
import type { AllSettings } from "@/lib/repo/settings";
import { fromPgVector } from "@/lib/ai/embeddings";
import { loadProfile } from "@/lib/feed/service";
import { isPractice, isStrategic, rankFeed, similarity, targetMix, type Bucket, type Candidate, type FeedMix, type UserSignalState } from "@/lib/feed/recommend";
import { checkUrlSyntax } from "@/lib/security/url-safety";
import { datePlausibility, tokens } from "./checks";
import type { EvalSummary, FeedMetrics, Finding } from "./types";

export const MIN_COHORT = 3;
const TOP = 20;
const BUCKETS: Bucket[] = ["interest", "strategic", "adjacent", "practice", "serendipity"];
/** Explanations that say nothing specific about why an item is shown. */
const VAGUE_REASONS = new Set(["", "relevant to scholarly publishing.", "recommended for you.", "recommended."]);

interface CandRow {
  id: string; event_id: string; organisations: string[]; themes: string[]; technologies: string[]; tnq_products: string[]; value_chain_stages: string[];
  category: string; content_type: string; source_name: string; is_adjacent: boolean; industry: string; relevance_score: number | null; impact_score: number | null;
  novelty_score: number | null; source_reliability: string; publication_date: string | null; discovered_at: string; version: number; event_version: number;
  last_material_change: string | null; related_opportunity_ids: string[]; embedding: string | null;
}

/** Mirrors the feed's stage-1 candidate retrieval (src/lib/feed/service.ts) so the evaluation ranks what users see. */
async function loadCandidates(db: Db, now: Date): Promise<Candidate[]> {
  const rows = (await db.query<CandRow>(
    `select s.id, s.event_id, s.organisations, s.themes, s.technologies, s.tnq_products, s.value_chain_stages, s.category, s.content_type,
            s.source_name, s.is_adjacent, s.industry, s.relevance_score, s.impact_score, s.novelty_score, s.source_reliability, s.publication_date, s.discovered_at,
            s.version, e.version as event_version, s.last_material_change, s.related_opportunity_ids, s.embedding::text as embedding
       from market_signals s join market_events e on e.id = s.event_id
      where s.discovered_at > $1::timestamptz - interval '21 days'
         or (s.discovered_at > $1::timestamptz - interval '120 days' and (s.impact_score >= 4 or s.content_type = 'regulatory' or cardinality(s.related_opportunity_ids) > 0))
         or s.updated_at > $1::timestamptz - interval '7 days'
      order by s.overall_score desc limit 1500`, [now.toISOString()])).rows;
  return rows.map((r) => ({
    id: r.id, eventId: r.event_id, organisations: r.organisations, themes: r.themes, technologies: r.technologies, tnqProducts: r.tnq_products,
    stages: r.value_chain_stages, category: r.category, contentType: r.content_type, sourceName: r.source_name, isAdjacent: r.is_adjacent,
    publishingRelevant: r.industry === "scholarly_publishing", relevance: r.relevance_score ?? 2, impact: r.impact_score ?? 2, novelty: r.novelty_score ?? 3,
    reliability: r.source_reliability, publishedAt: r.publication_date ? new Date(r.publication_date) : null, discoveredAt: new Date(r.discovered_at),
    version: r.version, eventVersion: r.event_version, lastMaterialChange: r.last_material_change, relatedOpportunityIds: r.related_opportunity_ids,
    embedding: r.embedding ? fromPgVector(r.embedding) : null,
  }));
}

async function loadStates(db: Db, userId: string) {
  const rows = (await db.query<{ signal_id: string; event_id: string; reading_status: UserSignalState["readingStatus"]; archived_at: string | null; dismissed: boolean; saved: boolean; last_consumed_signal_version: number | null; last_consumed_event_version: number | null; feedback: string | null }>(
    "select signal_id, event_id, reading_status, archived_at, dismissed, saved, last_consumed_signal_version, last_consumed_event_version, feedback from user_signal_states where user_id = $1", [userId])).rows;
  const states = new Map<string, UserSignalState>();
  const eventStates = new Map<string, UserSignalState[]>();
  for (const r of rows) {
    const s: UserSignalState = { signalId: r.signal_id, eventId: r.event_id, readingStatus: r.reading_status, archivedAt: r.archived_at ? new Date(r.archived_at) : null, dismissed: r.dismissed, saved: r.saved, lastConsumedSignalVersion: r.last_consumed_signal_version, lastConsumedEventVersion: r.last_consumed_event_version };
    states.set(r.signal_id, s);
    eventStates.set(r.event_id, [...(eventStates.get(r.event_id) ?? []), s]);
  }
  return { states, eventStates, rows };
}

const contentFeatures = (c: Pick<Candidate, "organisations" | "themes" | "technologies">) => [
  ...c.organisations.map((o) => `organisation:${o}`), ...c.themes.map((t) => `theme:${t}`), ...c.technologies.map((t) => `technology:${t}`),
];

async function feedbackFeatures(db: Db, rows: { signal_id: string; dismissed: boolean; saved: boolean; feedback: string | null }[]) {
  const neg = rows.filter((r) => r.feedback === "less" || r.feedback === "not_relevant" || r.dismissed).map((r) => r.signal_id);
  const pos = rows.filter((r) => r.saved || r.feedback === "more").map((r) => r.signal_id);
  const load = async (ids: string[]) => {
    if (!ids.length) return new Set<string>();
    const s = (await db.query<{ organisations: string[]; themes: string[]; technologies: string[] }>("select organisations, themes, technologies from market_signals where id = any($1::uuid[])", [ids])).rows;
    return new Set(s.flatMap(contentFeatures));
  };
  const [n, p] = [await load(neg), await load(pos)];
  for (const k of p) n.delete(k); // mixed signals are not a clear negative
  return { negative: n, positive: p, hasNegative: neg.length > 0, hasPositive: pos.length > 0 };
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Offline metrics for one user's For You list. In-memory only: never stored or returned per user by the evaluator. */
export async function feedMetricsForUser(db: Db, settings: AllSettings, userId: string, now: Date, candidates?: Candidate[]): Promise<FeedMetrics | null> {
  const cands = candidates ?? (await loadCandidates(db, now));
  const { states, eventStates, rows } = await loadStates(db, userId);
  const profile = await loadProfile(db, userId, now);
  const ranked = rankFeed({ candidates: cands, states, eventStates, profile, weights: settings.ranking_weights, mix: settings.feed_mix as FeedMix, now, orgName: settings.org_context.companyName, limit: TOP });
  if (!ranked.length) return null;
  const byId = new Map(cands.map((c) => [c.id, c]));
  const items = ranked.map((r) => ({ r, c: byId.get(r.id)! }));
  const n = items.length;

  const followed = [
    ...[...profile.follows.organisation].map((v) => `organisation:${v}`), ...[...profile.follows.theme].map((v) => `theme:${v}`),
    ...[...profile.follows.technology].map((v) => `technology:${v}`), ...[...profile.follows.product].map((v) => `product:${v}`),
  ];
  const present = new Set(items.flatMap(({ c }) => [...contentFeatures(c), ...c.tnqProducts.map((p) => `product:${p}`)]));
  const followCoverage = followed.length ? followed.filter((f) => present.has(f)).length / followed.length : null;

  const mix = Object.fromEntries(BUCKETS.map((b) => [b, r3(items.filter(({ r }) => r.bucket === b).length / n)])) as FeedMetrics["mix"];
  const target = targetMix(settings.feed_mix as FeedMix, profile.explorationLevel);
  const mixDeviation = BUCKETS.reduce((a, b) => a + Math.abs(mix[b] - target[b]), 0) / 2;

  let simSum = 0, pairs = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { simSum += similarity(items[i].c, items[j].c); pairs++; }
  let redundant = 0;
  for (let i = 1; i < n; i++) {
    const a = items[i - 1].c, b = items[i].c;
    if (a.eventId === b.eventId || similarity(a, b) >= 0.85) redundant++;
  }
  const ages = items.map(({ c }) => (now.getTime() - (c.publishedAt ?? c.discoveredAt).getTime()) / 86_400_000).sort((a, b) => a - b);
  const median = ages.length % 2 ? ages[(ages.length - 1) / 2] : (ages[ages.length / 2 - 1] + ages[ages.length / 2]) / 2;

  const fb = await feedbackFeatures(db, rows);
  const matches = (set: Set<string>) => items.filter(({ c }) => contentFeatures(c).some((f) => set.has(f))).length / n;

  return {
    followCoverage: followCoverage == null ? null : r3(followCoverage),
    strategicShareTop20: r3(items.filter(({ c }) => isStrategic(c)).length / n),
    offScopeShareTop20: r3(items.filter(({ c }) => !c.publishingRelevant && !c.isAdjacent && !isPractice(c)).length / n),
    mix, targetMix: Object.fromEntries(BUCKETS.map((b) => [b, r3(target[b])])) as FeedMetrics["targetMix"], mixDeviation: r3(mixDeviation),
    avgPairwiseSimilarity: pairs ? r3(simSum / pairs) : 0,
    redundancy: n > 1 ? r3(redundant / (n - 1)) : 0,
    medianAgeDays: Math.round(median * 10) / 10,
    freshShare7d: r3(ages.filter((a) => a <= 7).length / n),
    explanationCoverage: r3(items.filter(({ r }) => !VAGUE_REASONS.has(r.reason.trim().toLowerCase())).length / n),
    negativeMatchShare: fb.hasNegative ? r3(matches(fb.negative)) : null,
    positiveMatchShare: fb.hasPositive ? r3(matches(fb.positive)) : null,
    items: n,
  };
}

const mean = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x != null && Number.isFinite(x));
  return v.length ? r3(v.reduce((a, b) => a + b, 0) / v.length) : null;
};

export interface FeedEvaluation {
  status: "ok" | "skipped";
  reason?: string;
  users: number;
  metrics: EvalSummary["feed"]["metrics"];
  suppressed: string[];
  findings: Finding[];
}

/** Aggregates over active users. Only cohort-level numbers and counts are returned. */
export async function evaluateFeed(db: Db, settings: AllSettings, now: Date): Promise<FeedEvaluation> {
  const users = (await db.query<{ id: string }>(
    "select id from users where coalesce(last_seen_at, created_at) > $1::timestamptz - interval '30 days' order by id limit 500", [now.toISOString()])).rows;
  if (!users.length) return { status: "skipped", reason: "no active users", users: 0, metrics: {}, suppressed: [], findings: [] };
  const candidates = await loadCandidates(db, now);
  if (!candidates.length) return { status: "skipped", reason: "no candidate signals", users: users.length, metrics: {}, suppressed: [], findings: [] };
  const per: FeedMetrics[] = [];
  for (const u of users) {
    const m = await feedMetricsForUser(db, settings, u.id, now, candidates);
    if (m) per.push(m);
  }
  if (!per.length) return { status: "skipped", reason: "no ranked items for any user", users: users.length, metrics: {}, suppressed: [], findings: [] };

  const t = settings.evaluation.feedTargets;
  const suppressed: string[] = [];
  const small = per.length < MIN_COHORT;
  const metrics: FeedEvaluation["metrics"] = {
    followCoverage: mean(per.map((p) => p.followCoverage)),
    strategicShareTop20: mean(per.map((p) => p.strategicShareTop20)),
    offScopeShareTop20: mean(per.map((p) => p.offScopeShareTop20)),
    mixDeviation: mean(per.map((p) => p.mixDeviation)),
    avgPairwiseSimilarity: mean(per.map((p) => p.avgPairwiseSimilarity)),
    redundancy: mean(per.map((p) => p.redundancy)),
    medianAgeDays: mean(per.map((p) => p.medianAgeDays)),
    freshShare7d: mean(per.map((p) => p.freshShare7d)),
    explanationCoverage: mean(per.map((p) => p.explanationCoverage)),
    negativeMatchShare: small ? null : mean(per.map((p) => p.negativeMatchShare)),
    positiveMatchShare: small ? null : mean(per.map((p) => p.positiveMatchShare)),
    mix: Object.fromEntries(BUCKETS.map((b) => [b, mean(per.map((p) => p.mix[b])) ?? 0])) as FeedMetrics["mix"],
    targetMix: Object.fromEntries(BUCKETS.map((b) => [b, mean(per.map((p) => p.targetMix[b])) ?? 0])) as FeedMetrics["targetMix"],
  };
  if (small) suppressed.push("negativeMatchShare", "positiveMatchShare");

  // Findings report how many feeds miss a target, never which users.
  const findings: Finding[] = [];
  const miss = (label: string, check: string, count: number, severity: Finding["severity"] = "warning", details: Record<string, unknown> = {}) => {
    if (count > 0) findings.push({ subjectType: "feed", subjectId: null, check, severity, message: `${count} of ${per.length} evaluated feeds: ${label}.`, details: { feeds: per.length, count, ...details } });
  };
  miss(`strategic share of top ${TOP} below ${t.minStrategicShareTop20}`, "feed.strategic_share", per.filter((p) => p.strategicShareTop20 < t.minStrategicShareTop20).length);
  miss(`over ${t.maxOffScopeShareTop20} of top ${TOP} is outside the coverage scope (not STM, an adjacent market or product practice)`, "feed.off_scope", per.filter((p) => p.offScopeShareTop20 > t.maxOffScopeShareTop20).length);
  miss(`average pairwise similarity above ${t.maxAvgSimilarity} (low diversity)`, "feed.diversity", per.filter((p) => p.avgPairwiseSimilarity > t.maxAvgSimilarity).length);
  miss(`adjacent redundancy above ${t.maxRedundancy}`, "feed.redundancy", per.filter((p) => p.redundancy > t.maxRedundancy).length);
  miss(`bucket mix deviates from target by more than ${t.maxMixDeviation}`, "feed.mix", per.filter((p) => p.mixDeviation > t.maxMixDeviation).length, "info");
  miss(`explanation coverage below ${t.minExplanationCoverage}`, "feed.explanations", per.filter((p) => p.explanationCoverage < t.minExplanationCoverage).length);
  miss("followed interests not represented in the top 20", "feed.follow_coverage", per.filter((p) => p.followCoverage != null && p.followCoverage === 0).length, "info");
  if (!small) miss(`over ${t.maxNegativeMatchShare} of top-${TOP} items share features the user marked less or not relevant`, "feed.negative_feedback", per.filter((p) => (p.negativeMatchShare ?? 0) > t.maxNegativeMatchShare).length);
  return { status: "ok", users: per.length, metrics, suppressed, findings };
}

// ── Global feed hygiene ─────────────────────────────────────────────────────

export interface HygieneResult {
  findings: Finding[];
  counts: { missingSourceUrl: number; insecureThumbnails: number; injectionHighRank: number; possibleDuplicates: number; implausibleDates: number };
}

const MAX_PER_CHECK = 30;

export async function feedHygiene(db: Db, now: Date): Promise<HygieneResult> {
  const sigs = (await db.query<{ id: string; event_id: string; headline: string; source_url: string | null; thumbnail_url: string | null; publication_date: string | null; event_date: string | null; overall_score: number; relevance_score: number | null; is_featured: boolean; discovered_at: string }>(
    `select id, event_id, coalesce(curated_headline, original_headline) as headline, source_url, thumbnail_url, publication_date, event_date, overall_score,
            relevance_score, is_featured, discovered_at
       from market_signals where discovered_at > $1::timestamptz - interval '30 days' or updated_at > $1::timestamptz - interval '7 days'
      order by discovered_at desc limit 2000`, [now.toISOString()])).rows;
  const counts = { missingSourceUrl: 0, insecureThumbnails: 0, injectionHighRank: 0, possibleDuplicates: 0, implausibleDates: 0 };
  const findings: Finding[] = [];
  const add = (key: keyof typeof counts, fnd: Finding) => {
    if (counts[key]++ < MAX_PER_CHECK) findings.push(fnd);
  };

  const injected = new Set(sigs.length ? (await db.query<{ event_id: string }>(
    "select distinct event_id from articles where event_id = any($1::uuid[]) and metadata->>'injectionSuspected' = 'true'", [[...new Set(sigs.map((s) => s.event_id))]])).rows.map((r) => r.event_id) : []);

  for (const s of sigs) {
    if (!s.source_url || !checkUrlSyntax(s.source_url).ok) {
      add("missingSourceUrl", { subjectType: "signal", subjectId: s.id, check: "hygiene.source_url", severity: "critical", message: "Signal has no valid source URL: its facts cannot be traced to a source." });
    }
    if (s.thumbnail_url && !s.thumbnail_url.startsWith("https://") && !s.thumbnail_url.startsWith("/")) {
      add("insecureThumbnails", { subjectType: "signal", subjectId: s.id, check: "hygiene.thumbnail", severity: "warning", message: "Thumbnail is not served over HTTPS.", details: { scheme: s.thumbnail_url.split(":")[0].slice(0, 10) } });
    }
    if (injected.has(s.event_id) && (Number(s.overall_score) >= 60 || (s.relevance_score ?? 0) >= 4 || s.is_featured)) {
      add("injectionHighRank", { subjectType: "signal", subjectId: s.id, check: "hygiene.injection", severity: "critical", message: "Source flagged for prompt-injection content, yet the signal ranks highly.", details: { overall_score: Number(s.overall_score), relevance: s.relevance_score, featured: s.is_featured } });
    }
    const dp = datePlausibility({ publicationDate: s.publication_date, eventDate: s.event_date }, now);
    if (dp.length) add("implausibleDates", { subjectType: "signal", subjectId: s.id, check: "hygiene.dates", severity: "warning", message: `Implausible dates: ${dp.join("; ")}.` });
  }

  // Possible missed merges: very similar headlines within a week, different events.
  const tok = sigs.map((s) => ({ s, t: tokens(s.headline), at: new Date(s.discovered_at).getTime() }));
  const seen = new Set<string>();
  for (let i = 0; i < tok.length; i++) {
    for (let j = i + 1; j < tok.length; j++) {
      const a = tok[i], b = tok[j];
      if (Math.abs(a.at - b.at) > 7 * 86_400_000) break; // sorted by discovered_at desc
      if (a.s.event_id === b.s.event_id || a.t.size < 3 || b.t.size < 3) continue;
      let inter = 0;
      for (const x of a.t) if (b.t.has(x)) inter++;
      const jac = inter / (a.t.size + b.t.size - inter);
      if (jac < 0.6) continue;
      const key = [a.s.event_id, b.s.event_id].sort().join(":");
      if (seen.has(key)) continue;
      seen.add(key);
      add("possibleDuplicates", { subjectType: "signal", subjectId: a.s.id, check: "hygiene.duplicate_event", severity: "warning", score: r3(jac), message: `Possible missed merge: headline is ${Math.round(jac * 100)}% similar to another event from the same week.`, details: { otherSignalId: b.s.id, similarity: r3(jac) } });
    }
  }
  return { findings, counts };
}
