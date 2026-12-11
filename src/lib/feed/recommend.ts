/**
 * Deterministic, explainable recommendation engine (section 30). AI is used upstream for
 * classification and embeddings only; ranking itself is transparent arithmetic.
 */

import { cosine } from "@/lib/ai/embeddings";

export interface Candidate {
  id: string;
  eventId: string;
  organisations: string[];
  themes: string[];
  technologies: string[];
  tnqProducts: string[];
  stages: string[];
  category: string;
  contentType: string;
  sourceName: string;
  isAdjacent: boolean;
  publishingRelevant: boolean;
  relevance: number; // 1..5
  impact: number; // 1..5
  novelty: number; // 1..5
  reliability: string;
  publishedAt: Date | null;
  discoveredAt: Date;
  version: number;
  eventVersion: number;
  lastMaterialChange: string | null;
  relatedOpportunityIds: string[];
  embedding?: number[] | null;
}

export interface UserSignalState {
  signalId: string;
  eventId: string;
  readingStatus: "unread" | "opened" | "read" | "dismissed";
  archivedAt: Date | null;
  dismissed: boolean;
  saved: boolean;
  lastConsumedSignalVersion: number | null;
  lastConsumedEventVersion: number | null;
}

export interface UserProfile {
  follows: { organisation: Set<string>; theme: Set<string>; technology: Set<string>; product: Set<string> };
  /** Behavioural weights keyed "kind:value", already time-decayed, in [-1, 1]. */
  behaviour: Map<string, number>;
  savedOpportunityIds: Set<string>;
  blockedSources: Set<string>;
  explorationLevel: number; // 0..1, 0.5 = configured mix
  interestCentroid?: number[] | null;
  themeLabels?: Record<string, string>;
}

export interface RankingWeights { personal: number; strategic: number; recency: number; impact: number; novelty: number; reliability: number }
/** Target shares per bucket. `practice` is product management practice content; older stored mixes without it read as 0. */
export interface FeedMix { interest: number; strategic: number; adjacent: number; practice: number; serendipity: number }
export type Bucket = keyof FeedMix;

export interface RankedItem {
  id: string;
  score: number;
  bucket: Bucket;
  reason: string;
  updated: boolean;
  components: Record<string, number>;
}

// ── Stage 2: consumption filter ───────────────────────────────────────────────

export type Eligibility = { eligible: true; resurfaced: boolean } | { eligible: false; why: string };

/**
 * A signal is excluded when dismissed, from a blocked source, archived without a material update,
 * or when its event was already consumed at the current event version (redundant coverage).
 * Restored items have their consumption cleared and become eligible again.
 */
export function eligibility(c: Candidate, state: UserSignalState | undefined, eventStates: UserSignalState[], profile: Pick<UserProfile, "blockedSources">): Eligibility {
  if (profile.blockedSources.has(c.sourceName)) return { eligible: false, why: "blocked_source" };
  if (state?.dismissed) return { eligible: false, why: "dismissed" };
  const consumedSignal = state?.lastConsumedSignalVersion ?? null;
  const archived = !!state?.archivedAt;
  if (archived) {
    if (consumedSignal != null && c.version > consumedSignal) return { eligible: true, resurfaced: true };
    return { eligible: false, why: "archived" };
  }
  // Event-level awareness: reading any coverage of this event version makes other coverage redundant.
  const consumedEventVersion = Math.max(-1, ...eventStates.filter((s) => s.signalId !== c.id && s.lastConsumedEventVersion != null).map((s) => s.lastConsumedEventVersion!));
  if (consumedEventVersion >= c.eventVersion) return { eligible: false, why: "event_consumed" };
  if (consumedEventVersion >= 0 && c.eventVersion > consumedEventVersion) return { eligible: true, resurfaced: true };
  if (state && state.readingStatus !== "unread" && consumedSignal != null && c.version <= consumedSignal) return { eligible: false, why: "consumed" };
  return { eligible: true, resurfaced: false };
}

// ── Stage 3: personal relevance ───────────────────────────────────────────────

export interface PersonalMatch {
  score: number; // 0..1
  explicit: { kind: "organisation" | "theme" | "technology" | "product" | "opportunity"; value: string } | null;
  behaviouralTop: { key: string; weight: number } | null;
  negative: boolean;
}

export function personalRelevance(c: Candidate, p: UserProfile): PersonalMatch {
  let explicit: PersonalMatch["explicit"] = null;
  let ex = 0;
  const consider = (v: number, e: NonNullable<PersonalMatch["explicit"]>) => {
    if (v > ex) { ex = v; explicit = e; }
  };
  for (const o of c.organisations) if (p.follows.organisation.has(o)) consider(1, { kind: "organisation", value: o });
  for (const pr of c.tnqProducts) if (p.follows.product.has(pr)) consider(0.85, { kind: "product", value: pr });
  for (const id of c.relatedOpportunityIds) if (p.savedOpportunityIds.has(id)) consider(0.8, { kind: "opportunity", value: id });
  for (const t of c.themes) if (p.follows.theme.has(t)) consider(0.8, { kind: "theme", value: t });
  for (const t of c.technologies) if (p.follows.technology.has(t)) consider(0.7, { kind: "technology", value: t });

  const features = featureKeys(c);
  let beh = 0;
  let top: PersonalMatch["behaviouralTop"] = null;
  for (const f of features) {
    const w = p.behaviour.get(f);
    if (w == null) continue;
    beh += w;
    if (w > 0 && (!top || w > top.weight)) top = { key: f, weight: w };
  }
  const behNorm = Math.tanh(beh); // -1..1, saturating so one interaction cannot dominate
  const sem = p.interestCentroid && c.embedding ? Math.max(0, cosine(p.interestCentroid, c.embedding)) : 0;
  const score = Math.max(0, Math.min(1, ex * 0.6 + Math.max(-0.6, behNorm) * 0.3 + sem * 0.1 + (ex === 0 && behNorm > 0 ? behNorm * 0.2 : 0)));
  return { score, explicit, behaviouralTop: top, negative: behNorm < -0.2 };
}

export function featureKeys(c: Pick<Candidate, "organisations" | "themes" | "technologies" | "category" | "sourceName">): string[] {
  return [
    ...c.organisations.map((o) => `organisation:${o}`),
    ...c.themes.map((t) => `theme:${t}`),
    ...c.technologies.map((t) => `technology:${t}`),
    `category:${c.category}`,
    `source:${c.sourceName}`,
  ];
}

// ── Stage 5: content-type specific recency decay ─────────────────────────────

/** Half-lives in days. Regulatory items stay relevant until superseded; opportunity-linked items keep a floor. */
export const HALF_LIFE_DAYS: Record<string, number> = {
  breaking: 1.5, news: 4, community: 3, opinion: 6, product: 7, financial: 10, strategic: 21, research: 45, regulatory: 120,
};

export function recency(c: Pick<Candidate, "contentType" | "publishedAt" | "discoveredAt" | "relatedOpportunityIds">, now: Date): number {
  const t = (c.publishedAt ?? c.discoveredAt).getTime();
  const days = Math.max(0, (now.getTime() - t) / 86_400_000);
  const hl = HALF_LIFE_DAYS[c.contentType] ?? 5;
  const r = Math.pow(0.5, days / hl);
  return c.relatedOpportunityIds.length ? Math.max(0.6, r) : r;
}

const n15 = (v: number) => (Math.min(5, Math.max(1, v || 1)) - 1) / 4;
const RELIABILITY: Record<string, number> = { high: 1, medium: 0.65, low: 0.35, community: 0.25 };

// ── Stage 6: similarity for diversity ────────────────────────────────────────

export function similarity(a: Candidate, b: Candidate): number {
  const jac = (x: string[], y: string[]) => {
    if (!x.length || !y.length) return 0;
    const s = new Set(x);
    const inter = y.filter((v) => s.has(v)).length;
    return inter / (x.length + y.length - inter);
  };
  const attr =
    0.35 * (a.organisations.some((o) => b.organisations.includes(o)) ? 1 : 0) +
    0.2 * (a.sourceName === b.sourceName ? 1 : 0) +
    0.15 * (a.category === b.category ? 1 : 0) +
    0.2 * jac(a.themes, b.themes) +
    0.1 * jac(a.stages, b.stages);
  const sem = a.embedding && b.embedding ? cosine(a.embedding, b.embedding) : 0;
  return Math.max(attr, sem);
}

export function targetMix(mix: FeedMix, explorationLevel: number): FeedMix {
  const f = (Math.min(1, Math.max(0, explorationLevel)) - 0.5) * 2; // -1..1
  const shift = 0.2 * f;
  const m = {
    interest: Math.max(0.2, mix.interest - shift),
    strategic: mix.strategic,
    adjacent: Math.max(0, mix.adjacent + shift * 0.6),
    practice: Math.max(0, mix.practice ?? 0),
    serendipity: Math.max(0, mix.serendipity + shift * 0.4),
  };
  const total = m.interest + m.strategic + m.adjacent + m.practice + m.serendipity;
  return { interest: m.interest / total, strategic: m.strategic / total, adjacent: m.adjacent / total, practice: m.practice / total, serendipity: m.serendipity / total };
}

export function isStrategic(c: Candidate) {
  return c.publishingRelevant && (c.relevance >= 4 || (c.impact >= 4 && c.relevance >= 3));
}

/** Product management practice content (articles on how to do product work). */
export function isPractice(c: Pick<Candidate, "category">) {
  return c.category === "product_management";
}

export interface RankInput {
  candidates: Candidate[];
  states: Map<string, UserSignalState>;
  eventStates: Map<string, UserSignalState[]>;
  profile: UserProfile;
  weights: RankingWeights;
  mix: FeedMix;
  now: Date;
  orgName: string;
  limit?: number;
  lambda?: number;
}

/** Stages 2–7 plus explanations. Output order is stored per browsing session (stage 8). */
export function rankFeed(input: RankInput): RankedItem[] {
  const { profile, weights: w, now } = input;
  const wTotal = w.personal + w.strategic + w.recency + w.impact + w.novelty + w.reliability || 1;

  type Scored = { c: Candidate; base: number; bucket: Bucket; personal: PersonalMatch; resurfaced: boolean; comps: Record<string, number> };
  const scored: Scored[] = [];
  for (const c of input.candidates) {
    const el = eligibility(c, input.states.get(c.id), input.eventStates.get(c.eventId) ?? [], profile);
    if (!el.eligible) continue;
    const personal = personalRelevance(c, profile);
    const comps = {
      personal: personal.score,
      strategic: n15(c.relevance),
      recency: recency(c, now),
      impact: n15(c.impact),
      novelty: n15(c.novelty),
      reliability: RELIABILITY[c.reliability] ?? 0.5,
    };
    let base = (w.personal * comps.personal + w.strategic * comps.strategic + w.recency * comps.recency + w.impact * comps.impact + w.novelty * comps.novelty + w.reliability * comps.reliability) / wTotal;
    if (el.resurfaced) base += 0.08;
    const strategic = isStrategic(c);
    // Explicit negative feedback lowers ranking, but strategically important signals stay eligible.
    if (personal.negative && !strategic) base *= 0.6;
    const bucket: Bucket = personal.score >= 0.3 ? "interest" : isPractice(c) ? "practice" : strategic ? "strategic" : c.isAdjacent ? "adjacent" : personal.negative ? "serendipity" : c.publishingRelevant ? "interest" : "serendipity";
    scored.push({ c, base, bucket, personal, resurfaced: el.resurfaced, comps });
  }

  // Stages 6–7: greedy MMR with bucket targets.
  const lambda = input.lambda ?? 0.75;
  const limit = Math.min(input.limit ?? 300, scored.length);
  const mix = targetMix(input.mix, profile.explorationLevel);
  const remaining = new Set(scored.map((_, i) => i));
  const picked: number[] = [];
  const counts: Record<Bucket, number> = { interest: 0, strategic: 0, adjacent: 0, practice: 0, serendipity: 0 };
  const QUALITY_FLOOR = 0.22;

  const mmr = (i: number) => {
    let maxSim = 0;
    // Compare with the most recent picks only: prevents consecutive near-duplicates and keeps it O(n·k).
    for (const j of picked.slice(-8)) maxSim = Math.max(maxSim, similarity(scored[i].c, scored[j].c));
    return lambda * scored[i].base - (1 - lambda) * maxSim;
  };

  while (picked.length < limit && remaining.size) {
    const pos = picked.length + 1;
    const deficits = (Object.keys(mix) as Bucket[]).map((b) => ({ b, d: mix[b] * pos - counts[b] })).sort((x, y) => y.d - x.d);
    let choice = -1;
    for (const { b, d } of deficits) {
      if (d <= 0) continue;
      let best = -1, bestV = -Infinity;
      for (const i of remaining) {
        if (scored[i].bucket !== b || scored[i].base < QUALITY_FLOOR) continue;
        const v = mmr(i);
        if (v > bestV) { bestV = v; best = i; }
      }
      if (best >= 0) { choice = best; break; }
    }
    if (choice < 0) {
      // No bucket candidate clears the floor: do not force irrelevant content, take the best overall.
      let bestV = -Infinity;
      for (const i of remaining) {
        const v = mmr(i);
        if (v > bestV) { bestV = v; choice = i; }
      }
    }
    remaining.delete(choice);
    picked.push(choice);
    counts[scored[choice].bucket]++;
  }

  return picked.map((i) => {
    const s = scored[i];
    return { id: s.c.id, score: Math.round(s.base * 1000) / 1000, bucket: s.bucket, reason: explain(s.c, s.personal, s.bucket, s.resurfaced, input.orgName, profile), updated: s.resurfaced, components: s.comps };
  });
}

// ── Explanations (section 33) ─────────────────────────────────────────────────

export function explain(c: Candidate, pm: PersonalMatch, bucket: Bucket, resurfaced: boolean, orgName: string, profile: Pick<UserProfile, "themeLabels">): string {
  const label = (t: string) => profile.themeLabels?.[t] ?? t.replace(/_/g, " ");
  if (resurfaced) return "New development since you last read about this.";
  const e = pm.explicit as PersonalMatch["explicit"];
  if (e) {
    switch (e.kind) {
      case "organisation": return `Because you follow ${e.value}.`;
      case "product": return `Relevant to ${e.value}.`;
      case "opportunity": return "Related to an opportunity you saved.";
      case "theme": return `Relevant to your interest in ${label(e.value).toLowerCase()}.`;
      case "technology": return `Relevant to your interest in ${e.value}.`;
    }
  }
  if (bucket === "interest" && pm.behaviouralTop) {
    const [kind, value] = pm.behaviouralTop.key.split(/:(.*)/s);
    if (kind === "theme") return `Relevant to your interest in ${label(value).toLowerCase()}.`;
    if (kind === "organisation") return `You often explore news about ${value}.`;
    if (kind === "technology") return `Relevant to your interest in ${value}.`;
    if (kind === "category") return `Matches the kind of developments you save and explore.`;
  }
  if (bucket === "strategic" || isStrategic(c)) {
    if (c.themes.length && c.relevance >= 4 && c.organisations.length > 1) return "Emerging trend across multiple organisations.";
    return `Strategically important for ${orgName}.`;
  }
  if (bucket === "practice" || isPractice(c)) return "Product management practice.";
  if (bucket === "adjacent" || c.isAdjacent) return "Innovation from an adjacent industry.";
  if (bucket === "serendipity") return "Recommended to broaden your perspective.";
  if (c.tnqProducts.length) return `Relevant to ${c.tnqProducts[0]}.`;
  return "Relevant to scholarly publishing.";
}

// ── Preference learning (section 31) ──────────────────────────────────────────

export const INTERACTION_DELTAS: Record<string, number> = {
  more_like_this: 0.35, save: 0.25, create_opportunity: 0.35, annotate: 0.25, follow: 0, // follows are explicit, stored separately
  expand_intelligence: 0.1, think_further: 0.12, explore_opportunity: 0.15, return_to_saved: 0.1,
  open: 0.03, impression: 0, mark_read: 0, archive: 0, restore: 0,
  less_like_this: -0.35, not_relevant: -0.45,
};

/** Gradual update: bounded step that shrinks as the weight approaches ±1. */
export function updateWeight(current: number, delta: number, featureCount: number): number {
  const step = delta / Math.sqrt(Math.max(1, featureCount));
  const next = current + step * (1 - Math.abs(current) * Math.sign(step) * Math.sign(current || step) * 0.5);
  return Math.max(-1, Math.min(1, next));
}

/** Older behavioural preferences fade (half-life 45 days). Explicit follows never decay. */
export function decayedWeight(weight: number, updatedAt: Date, now: Date, halfLifeDays = 45): number {
  const days = Math.max(0, (now.getTime() - updatedAt.getTime()) / 86_400_000);
  return weight * Math.pow(0.5, days / halfLifeDays);
}
