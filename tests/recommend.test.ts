import { describe, expect, it } from "vitest";
import {
  eligibility, explain, HALF_LIFE_DAYS, personalRelevance, rankFeed, recency, targetMix,
  type Candidate, type FeedMix, type RankingWeights, type UserProfile, type UserSignalState,
} from "@/lib/feed/recommend";

const NOW = new Date("2026-12-11T06:00:00Z");
const WEIGHTS: RankingWeights = { personal: 0.25, strategic: 0.25, recency: 0.15, impact: 0.15, novelty: 0.1, reliability: 0.1 };
const MIX: FeedMix = { interest: 0.6, strategic: 0.2, adjacent: 0.15, practice: 0, serendipity: 0.05 };

let k = 0;
function cand(o: Partial<Candidate> = {}): Candidate {
  k++;
  return {
    id: o.id ?? `s${k}`, eventId: o.eventId ?? `e${k}`, organisations: [], themes: [], technologies: [], tnqProducts: [], stages: [], category: "product",
    contentType: "news", sourceName: `Source ${k}`, isAdjacent: false, publishingRelevant: true, relevance: 3, impact: 3, novelty: 3, reliability: "high",
    publishedAt: new Date(NOW.getTime() - 3600_000), discoveredAt: NOW, version: 1, eventVersion: 1, lastMaterialChange: null, relatedOpportunityIds: [], ...o,
  };
}

function profile(o: Partial<UserProfile> = {}): UserProfile {
  return {
    follows: { organisation: new Set(), theme: new Set(), technology: new Set(), product: new Set() },
    behaviour: new Map(), savedOpportunityIds: new Set(), blockedSources: new Set(), explorationLevel: 0.5, themeLabels: { ai_peer_review: "AI in peer review" }, ...o,
  };
}

const state = (o: Partial<UserSignalState> & { signalId: string; eventId: string }): UserSignalState => ({
  readingStatus: "unread", archivedAt: null, dismissed: false, saved: false, lastConsumedSignalVersion: null, lastConsumedEventVersion: null, ...o,
});

function rank(candidates: Candidate[], p = profile(), states = new Map<string, UserSignalState>()) {
  const eventStates = new Map<string, UserSignalState[]>();
  for (const s of states.values()) eventStates.set(s.eventId, [...(eventStates.get(s.eventId) ?? []), s]);
  return rankFeed({ candidates, states, eventStates, profile: p, weights: WEIGHTS, mix: MIX, now: NOW, orgName: "TNQ Tech" });
}

describe("eligibility (consumption filter)", () => {
  it("suppresses other coverage of an event consumed at the current version, and resurfaces on a material event update", () => {
    const a = cand({ eventId: "E" });
    const b = cand({ eventId: "E" });
    const consumed = state({ signalId: a.id, eventId: "E", readingStatus: "opened", archivedAt: NOW, lastConsumedSignalVersion: 1, lastConsumedEventVersion: 1 });
    expect(eligibility(b, undefined, [consumed], profile())).toEqual({ eligible: false, why: "event_consumed" });
    expect(eligibility({ ...b, eventVersion: 2 }, undefined, [consumed], profile())).toEqual({ eligible: true, resurfaced: true });
  });

  it("archived items stay hidden until the signal version changes", () => {
    const a = cand();
    const st = state({ signalId: a.id, eventId: a.eventId, readingStatus: "read", archivedAt: NOW, lastConsumedSignalVersion: 1, lastConsumedEventVersion: 1 });
    expect(eligibility(a, st, [st], profile())).toMatchObject({ eligible: false });
    expect(eligibility({ ...a, version: 2 }, st, [st], profile())).toEqual({ eligible: true, resurfaced: true });
  });

  it("excludes dismissed items and blocked sources", () => {
    const a = cand({ sourceName: "Blocked" });
    expect(eligibility(a, undefined, [], profile({ blockedSources: new Set(["Blocked"]) }))).toMatchObject({ eligible: false, why: "blocked_source" });
    const b = cand();
    expect(eligibility(b, state({ signalId: b.id, eventId: b.eventId, dismissed: true }), [], profile())).toMatchObject({ eligible: false, why: "dismissed" });
  });
});

describe("diversity", () => {
  it("never shows more than two consecutive items from the same organisation when alternatives exist", () => {
    const cands = [
      ...Array.from({ length: 12 }, () => cand({ organisations: ["Elsevier"], sourceName: "Elsevier Newsroom", category: "product", relevance: 4, impact: 4 })),
      ...Array.from({ length: 6 }, (_, i) => cand({ organisations: [`Other ${i}`], relevance: 2, impact: 2 })),
    ];
    const ranked = rank(cands);
    const orgOf = new Map(cands.map((c) => [c.id, c.organisations[0]]));
    const seq = ranked.map((r) => orgOf.get(r.id));
    const othersLeft = (i: number) => seq.slice(i).some((o) => o !== "Elsevier");
    for (let i = 2; i < seq.length; i++) {
      if (seq[i] === "Elsevier" && seq[i - 1] === "Elsevier" && seq[i - 2] === "Elsevier") expect(othersLeft(i)).toBe(false);
    }
    expect(ranked).toHaveLength(cands.length);
  });
});

describe("exploration mix", () => {
  it("includes strategic, adjacent and serendipity items, not only personal interests", () => {
    const p = profile({ follows: { organisation: new Set(["Wiley"]), theme: new Set(), technology: new Set(), product: new Set() } });
    const cands = [
      ...Array.from({ length: 20 }, (_, i) => cand({ organisations: ["Wiley"], themes: [`t${i % 4}`], sourceName: `W${i % 5}`, relevance: 3 })),
      ...Array.from({ length: 5 }, () => cand({ organisations: ["Regulator"], relevance: 5, impact: 5, category: "regulation" })),
      ...Array.from({ length: 5 }, () => cand({ isAdjacent: true, publishingRelevant: false, relevance: 3, impact: 4, category: "technology" })),
    ];
    const top = rank(cands, p).slice(0, 20);
    const buckets = new Set(top.map((r) => r.bucket));
    expect(buckets.has("interest")).toBe(true);
    expect(buckets.has("strategic")).toBe(true);
    expect(buckets.has("adjacent")).toBe(true);
    expect(top.filter((r) => r.bucket === "interest").length).toBeGreaterThan(top.length / 2 - 1);
  });

  it("the exploration level shifts the target mix towards discovery", () => {
    const low = targetMix(MIX, 0);
    const high = targetMix(MIX, 1);
    expect(high.interest).toBeLessThan(low.interest);
    expect(high.adjacent + high.serendipity).toBeGreaterThan(low.adjacent + low.serendipity);
    for (const m of [low, high]) expect(m.interest + m.strategic + m.adjacent + m.serendipity).toBeCloseTo(1, 6);
  });
});

describe("explanations", () => {
  it("explains explicit follows, themes, products, behaviour, strategy, adjacency and updates", () => {
    const p = profile({
      follows: { organisation: new Set(["Elsevier"]), theme: new Set(["ai_peer_review"]), technology: new Set(), product: new Set(["Proof Central"]) },
      behaviour: new Map([["organisation:Frontiers", 0.6]]),
    });
    const ex = (c: Candidate, bucket: "interest" | "strategic" | "adjacent" | "serendipity" = "interest", resurfaced = false) => explain(c, personalRelevance(c, p), bucket, resurfaced, "TNQ Tech", p);
    expect(ex(cand({ organisations: ["Elsevier"] }))).toBe("Because you follow Elsevier.");
    expect(ex(cand({ themes: ["ai_peer_review"] }))).toBe("Relevant to your interest in ai in peer review.");
    expect(ex(cand({ tnqProducts: ["Proof Central"] }))).toBe("Relevant to Proof Central.");
    expect(ex(cand({ organisations: ["Frontiers"] }))).toBe("You often explore news about Frontiers.");
    expect(ex(cand({ relevance: 5, impact: 4 }), "strategic")).toBe("Strategically important for TNQ Tech.");
    expect(ex(cand({ relevance: 5, themes: ["x"], organisations: ["A", "B"] }), "strategic")).toBe("Emerging trend across multiple organisations.");
    expect(ex(cand({ isAdjacent: true, publishingRelevant: false, relevance: 2 }), "adjacent")).toBe("Innovation from an adjacent industry.");
    expect(ex(cand({ relevance: 2 }), "serendipity")).toBe("Recommended to broaden your perspective.");
    expect(ex(cand({ organisations: ["Elsevier"] }), "interest", true)).toBe("New development since you last read about this.");
  });

  it("every ranked item carries a non-empty reason", () => {
    const ranked = rank(Array.from({ length: 10 }, (_, i) => cand({ organisations: [`O${i}`], isAdjacent: i % 3 === 0, relevance: (i % 5) + 1 })));
    for (const r of ranked) expect(r.reason.length).toBeGreaterThan(5);
  });
});

describe("recency decay by content type", () => {
  it("decays breaking news fastest and regulatory slowest", () => {
    const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);
    const r = (contentType: string, d: number) => recency({ contentType, publishedAt: daysAgo(d), discoveredAt: NOW, relatedOpportunityIds: [] }, NOW);
    expect(r("breaking", 3)).toBeLessThan(r("news", 3));
    expect(r("news", 10)).toBeLessThan(r("research", 10));
    expect(r("research", 60)).toBeLessThan(r("regulatory", 60));
    for (const [type, hl] of Object.entries(HALF_LIFE_DAYS)) expect(r(type, hl)).toBeCloseTo(0.5, 5);
    expect(r("news", 0)).toBeCloseTo(1, 5);
  });

  it("keeps a floor for items linked to opportunities", () => {
    const old = { contentType: "breaking", publishedAt: new Date(NOW.getTime() - 30 * 86_400_000), discoveredAt: NOW };
    expect(recency({ ...old, relatedOpportunityIds: [] }, NOW)).toBeLessThan(0.01);
    expect(recency({ ...old, relatedOpportunityIds: ["o1"] }, NOW)).toBeGreaterThanOrEqual(0.6);
  });

  it("fresher items of equal quality rank above stale ones", () => {
    const fresh = cand({ organisations: ["A"], publishedAt: NOW });
    const stale = cand({ organisations: ["B"], publishedAt: new Date(NOW.getTime() - 9 * 86_400_000) });
    const ranked = rank([stale, fresh]);
    expect(ranked[0].id).toBe(fresh.id);
  });
});

describe("negative feedback", () => {
  it("lowers ranking for matching content but strategic items stay eligible", () => {
    const p = profile({ behaviour: new Map([["organisation:Gamma", -0.9], ["category:regulation", -0.9]]) });
    const strategic = cand({ organisations: ["Gamma"], category: "regulation", relevance: 5, impact: 5 });
    const ordinary = cand({ organisations: ["Gamma"], category: "regulation", relevance: 2 });
    const neutral = cand({ organisations: ["Delta"], relevance: 2 });
    const ranked = rank([strategic, ordinary, neutral], p);
    expect(ranked.map((r) => r.id)).toContain(strategic.id);
    expect(ranked.findIndex((r) => r.id === neutral.id)).toBeLessThan(ranked.findIndex((r) => r.id === ordinary.id));
  });
});
