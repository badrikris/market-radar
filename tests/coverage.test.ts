import { describe, expect, it } from "vitest";
import { classifyHeuristic } from "@/lib/intel/classify";
import { DEFAULT_SETTINGS } from "@/lib/config/defaults";
import { applyCoverageProfile, COVERAGE_PROFILE_VERSION, coverageProfileVersion } from "@/lib/config/coverage";
import { RETIRED_ORGANISATIONS, RETIRED_SOURCE_URLS, SOURCES } from "@/lib/config/seed";
import { getSetting, setSetting } from "@/lib/repo/settings";
import { rankFeed, targetMix, type Candidate, type UserProfile } from "@/lib/feed/recommend";
import { industryFor } from "@/lib/pipeline/agents/process";
import { makeUser, testDb } from "./helpers";

const ctx = DEFAULT_SETTINGS.org_context;
const orgs = [
  { name: "Elsevier", aliases: [], strategicImportance: 5, onWatchlist: true },
  { name: "OpenAI", aliases: ["ChatGPT"], strategicImportance: 3, onWatchlist: false },
];
const classify = (title: string, description: string, sourceCategory = "technology") =>
  classifyHeuristic({ title, description, content: "", sourceCategory, sourceReliability: "medium" }, orgs, ctx);

describe("STM coverage: heuristic classification", () => {
  it("does not treat general technology news as in scope", () => {
    const h = classify("OpenAI releases a faster model for developers", "The company published benchmarks and a new API for coding agents.");
    expect(h.publishingRelevant).toBe(false);
    expect(h.productManagement).toBe(false);
    expect(h.fromCoreSource).toBe(false);
    expect(h.adjacentIndustry).toBeNull();
  });

  it("treats STM value chain news as in scope", () => {
    const h = classify("Elsevier pilots AI screening of submitted manuscripts", "The publisher will check manuscripts for paper mill signals before peer review.");
    expect(h.publishingRelevant).toBe(true);
    expect(h.valueChainStages).toEqual(expect.arrayContaining(["peer_review", "research_integrity"]));
  });

  it("classifies product management sources as product management practice", () => {
    const h = classify("How to run continuous discovery", "Weekly customer interviews keep the product team close to the problem.", "product_management");
    expect(h.productManagement).toBe(true);
    expect(h.category).toBe("product_management");
    expect(h.contentType).toBe("opinion");
    expect(industryFor(h.category, h, null)).toBe("product_management");
  });

  it("marks horizontal adjacencies as adjacent industries", () => {
    const h = classify("Textbook publisher expands inclusive access courseware", "The courseware will be sold to colleges.", "adjacent");
    expect(h.adjacentIndustry).toBe("education_publishing");
    expect(industryFor(h.category, h, null)).toBe("education_publishing");
  });
});

describe("STM coverage: feed mix", () => {
  const NOW = new Date("2026-12-11T06:00:00Z");
  let k = 0;
  const cand = (o: Partial<Candidate>): Candidate => {
    k++;
    return {
      id: `s${k}`, eventId: `e${k}`, organisations: [], themes: [], technologies: [], tnqProducts: [], stages: [], category: "product", contentType: "news",
      sourceName: `Source ${k}`, isAdjacent: false, publishingRelevant: true, relevance: 3, impact: 3, novelty: 3, reliability: "high",
      publishedAt: NOW, discoveredAt: NOW, version: 1, eventVersion: 1, lastMaterialChange: null, relatedOpportunityIds: [], ...o,
    };
  };
  const profile: UserProfile = {
    follows: { organisation: new Set(), theme: new Set(), technology: new Set(), product: new Set() },
    behaviour: new Map(), savedOpportunityIds: new Set(), blockedSources: new Set(), explorationLevel: 0.5,
  };

  it("gives product management practice its own share of the feed", () => {
    const candidates = [
      ...Array.from({ length: 16 }, () => cand({})),
      ...Array.from({ length: 6 }, () => cand({ category: "product_management", publishingRelevant: false, relevance: 2 })),
    ];
    const ranked = rankFeed({ candidates, states: new Map(), eventStates: new Map(), profile, weights: DEFAULT_SETTINGS.ranking_weights, mix: DEFAULT_SETTINGS.feed_mix, now: NOW, orgName: "TNQ Tech", limit: 20 });
    const practice = ranked.filter((r) => r.bucket === "practice");
    expect(practice.length).toBeGreaterThanOrEqual(2);
    expect(practice[0].reason).toBe("Product management practice.");
  });

  it("reads a stored mix without a practice share as zero", () => {
    const m = targetMix({ interest: 0.6, strategic: 0.2, adjacent: 0.15, serendipity: 0.05 } as never, 0.5);
    expect(m.practice).toBe(0);
    expect(m.interest + m.strategic + m.adjacent + m.practice + m.serendipity).toBeCloseTo(1);
  });
});

describe("STM coverage profile on an existing database", () => {
  async function legacyDb() {
    const db = await testDb({ seed: false });
    // Simulate a deployment seeded with the earlier, technology-heavy defaults and then used.
    await db.query("insert into sources(name, kind, url, category, reliability) values ('Hugging Face Blog','rss',$1,'technology','medium'), ('TechCrunch — AI','rss',$2,'technology','medium')", [RETIRED_SOURCE_URLS[0], RETIRED_SOURCE_URLS[3]]);
    await db.query("insert into organisations(name, slug, org_type, strategic_importance, on_watchlist) values ('OpenAI','openai','technology_provider',3,true), ('Elsevier','elsevier','publisher',5,true)");
    await setSetting(db, "feed_mix", { interest: 0.6, strategic: 0.2, adjacent: 0.15, practice: 0, serendipity: 0.05 });
    await setSetting(db, "org_context", { ...DEFAULT_SETTINGS.org_context, description: "Our own words." });
    return db;
  }

  it("applies once, pauses retired feeds, unwatches general AI platforms and keeps user data", async () => {
    const db = await legacyDb();
    const user = await makeUser(db, "reader@example.org");
    const r = await applyCoverageProfile(db);
    expect(r.applied).toBe(true);
    expect(r.previousVersion).toBeNull();
    expect(r.changes.sourcesPaused).toBe(2);
    expect(r.changes.organisationsUnwatched).toBe(1);

    const retired = (await db.query<{ active: boolean }>("select active from sources where url = any($1::text[])", [RETIRED_SOURCE_URLS])).rows;
    expect(retired.every((s) => !s.active)).toBe(true);
    const pm = (await db.query<{ n: number }>("select count(*)::int as n from sources where category = 'product_management' and active")).rows[0].n;
    expect(pm).toBe(SOURCES.filter((s) => s[3] === "product_management").length);
    const openai = (await db.query<{ on_watchlist: boolean }>("select on_watchlist from organisations where name = $1", [RETIRED_ORGANISATIONS[0]])).rows[0];
    expect(openai.on_watchlist).toBe(false);

    expect(await getSetting(db, "feed_mix")).toEqual(DEFAULT_SETTINGS.feed_mix);
    expect((await getSetting(db, "evaluation")).feedTargets.maxOffScopeShareTop20).toBe(DEFAULT_SETTINGS.evaluation.feedTargets.maxOffScopeShareTop20);
    expect((await getSetting(db, "org_context")).description).toBe("Our own words."); // admin text is kept
    expect((await db.query("select 1 from users where id = $1", [user.id])).rows).toHaveLength(1);
    expect(await coverageProfileVersion(db)).toBe(COVERAGE_PROFILE_VERSION);

    // A paused feed that an admin re-activates stays active: the profile does not run again.
    await db.query("update sources set active = true where url = $1", [RETIRED_SOURCE_URLS[0]]);
    const again = await applyCoverageProfile(db);
    expect(again.applied).toBe(false);
    expect((await db.query<{ active: boolean }>("select active from sources where url = $1", [RETIRED_SOURCE_URLS[0]])).rows[0].active).toBe(true);

    // --force applies it again.
    expect((await applyCoverageProfile(db, { force: true })).applied).toBe(true);
  });
});
