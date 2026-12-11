import { describe, expect, it } from "vitest";
import { fakeProvider, makeUser, testDb } from "./helpers";
import type { Db } from "@/lib/db/types";
import { getBriefing, getCompanyIntel, getIntelligencePage, getThemes, listBriefings } from "@/lib/intel/queries";
import { exploreSignal } from "@/lib/intel/explore";
import { getAllSettings } from "@/lib/repo/settings";
import { emptyBrief } from "@/lib/intel/explore";
import { seedSignal } from "./intelligence.fixtures";

async function seedBriefing(db: Db) {
  const a = await seedSignal(db, { headline: "Elsevier launches AI peer review assistant", url: "https://news.example.org/a", orgs: ["Elsevier"], themes: ["peer_review_innovation"], daysAgo: 2 });
  const b = await seedSignal(db, { headline: "Wiley pilots reviewer-matching agent", url: "https://other.example.com/b", orgs: ["Wiley"], themes: ["peer_review_innovation"], daysAgo: 10, category: "partnership" });
  const c = await seedSignal(db, { headline: "Springer Nature reports revenue growth", url: "https://third.example.net/c", orgs: ["Springer Nature"], category: "financial", daysAgo: 3 });
  const old = await db.query<{ id: string }>(
    `insert into briefings(kind, briefing_date, status, sources_reviewed, new_signals, executive_summary, investigations, pm_questions, created_at)
     values ('morning', current_date - 1, 'complete', 10, 2, '[]', '[]', '[]', now() - interval '1 day') returning id`,
  );
  const br = await db.query<{ id: string }>(
    `insert into briefings(kind, briefing_date, status, sources_reviewed, new_signals, significant_insights, executive_summary, investigations, pm_questions)
     values ('evening', current_date, 'complete', 42, 3, 1, $1, $2, $3) returning id`,
    [
      JSON.stringify([{ what_changed: "Two publishers moved peer review tooling in-house", why_important: "Reduces outsourced review support", attention: "Watch pricing", signal_ids: [a, b, "00000000-0000-0000-0000-000000000000"] }]),
      JSON.stringify([{ action: "Interview two editorial directors at Wiley", rationale: "Confirm scope", signal_ids: [b] }]),
      JSON.stringify(["Which review steps would editors pay to automate?"]),
    ],
  );
  await db.query(
    `insert into insights(briefing_id, title, explanation, supporting_signal_ids, evidence_level, confidence, framework, challenge)
     values ($1, 'Peer review automation moves in-house', 'Two large publishers built tools.', $2, 3, 'medium', '{"what_changed":"x"}', '{"alternative_interpretations":["Pilots only"]}')`,
    [br.rows[0].id, [a, b]],
  );
  await db.query(
    `insert into threats(briefing_id, title, description, supporting_signal_ids, evidence_level, confidence, affected_business_areas)
     values ($1, 'Publisher insourcing', 'Publishers build review tools themselves.', $2, 2, 'low', '{Editorial services}')`,
    [br.rows[0].id, [a]],
  );
  const t = await db.query<{ id: string }>("insert into themes(slug, name, independent_developments) values ('peer_review_innovation','Peer review innovation',2) returning id");
  await db.query("insert into theme_signals(theme_id, signal_id, relation) values ($1,$2,'supporting'),($1,$3,'supporting'),($1,$4,'contradicting')", [t.rows[0].id, a, b, c]);
  await db.query("update organisations set on_watchlist = true where name in ('Elsevier','Wiley')");
  return { a, b, c, briefingId: br.rows[0].id, oldId: old.rows[0].id };
}

describe("intelligence queries", () => {
  it("return briefing sections from seeded data", async () => {
    const db = await testDb();
    const u = await makeUser(db, "pm@example.com");
    const s = await seedBriefing(db);
    const page = await getIntelligencePage(db, u.id);
    expect(page.briefing?.id).toBe(s.briefingId);
    expect(page.briefing?.kind).toBe("evening");
    expect(page.briefing?.sources_reviewed).toBe(42);
    expect(page.briefing?.executive_summary).toHaveLength(1);
    expect(page.briefing?.pm_questions).toEqual(["Which review steps would editors pay to automate?"]);
    expect(page.signals[s.a].headline).toContain("Elsevier");
    expect(page.signals["00000000-0000-0000-0000-000000000000"]).toBeUndefined();
    expect(page.insights[0].title).toBe("Peer review automation moves in-house");
    expect(page.insights[0].challenge?.alternative_interpretations).toEqual(["Pilots only"]);
    expect(page.threats[0].title).toBe("Publisher insourcing");
    expect(page.themes[0].supporting_count).toBe(2);
    expect(page.themes[0].contradicting).toHaveLength(1);
    expect(page.themes[0].weekly).toHaveLength(8);
    expect(page.themes[0].weekly.reduce((n, w) => n + w.developments, 0)).toBe(2);
    expect(page.briefings.map((b) => b.id)).toEqual([s.briefingId, s.oldId]);
    expect(typeof page.briefing?.created_at).toBe("string");
    const elsevier = page.watchlist.find((w) => w.name === "Elsevier");
    expect(elsevier?.latest?.id).toBe(s.a);
    expect(elsevier?.logo_url ?? null).toBeNull();
  });

  it("selects a briefing by id or by date and kind, and is empty before the first run", async () => {
    const db = await testDb();
    expect(await getBriefing(db)).toBeNull();
    expect(await listBriefings(db)).toEqual([]);
    const s = await seedBriefing(db);
    expect((await getBriefing(db, { briefingId: s.oldId }))?.kind).toBe("morning");
    const today = (await listBriefings(db))[0].briefing_date;
    expect((await getBriefing(db, { date: today, kind: "evening" }))?.id).toBe(s.briefingId);
  });

  it("weekly series covers 8 weeks and ignores developments outside the window", async () => {
    const db = await testDb();
    await seedBriefing(db);
    const old = await seedSignal(db, { headline: "Old development", url: "https://old.example.org/o", themes: ["peer_review_innovation"], daysAgo: 80 });
    await db.query("insert into theme_signals(theme_id, signal_id) select id, $1 from themes where slug = 'peer_review_innovation'", [old]);
    const themes = await getThemes(db);
    expect(themes[0].weekly).toHaveLength(8);
    expect(themes[0].weekly.reduce((n, w) => n + w.developments, 0)).toBe(2);
    expect(themes[0].supporting_count).toBe(3);
  });

  it("builds company intelligence by category", async () => {
    const db = await testDb();
    const u = await makeUser(db, "pm2@example.com");
    await seedBriefing(db);
    await seedSignal(db, { headline: "Elsevier raises journal prices", url: "https://p.example.org/x", orgs: ["Elsevier"], category: "pricing" });
    const org = (await db.query<{ id: string }>("select id from organisations where name = 'Elsevier'")).rows[0];
    const c = await getCompanyIntel(db, u.id, org.id);
    expect(c?.timeline).toHaveLength(2);
    expect(c?.products).toHaveLength(1);
    expect(c?.financial.map((f) => f.category)).toEqual(["pricing"]);
    expect(c?.following).toBe(false);
  });
});

describe("explore opportunity", () => {
  it("returns related signals by vector similarity and does not create an opportunity without AI", async () => {
    const db = await testDb();
    const a = await seedSignal(db, { headline: "A", url: "https://a.example.org/1", embedding: [1, 0, 0] });
    const b = await seedSignal(db, { headline: "B", url: "https://b.example.org/1", embedding: [0.9, 0.1, 0] });
    await seedSignal(db, { headline: "C", url: "https://c.example.org/1", embedding: [0, 0, 1] });
    const r = await exploreSignal(db, a, { provider: null });
    expect(r?.ai.configured).toBe(false);
    expect(r?.analysis).toBeNull();
    expect(r?.related[0].id).toBe(b);
    expect(r?.related.map((x) => x.id)).not.toContain(a);
    expect((await db.query("select 1 from opportunities")).rows).toHaveLength(0);
  });

  it("grounds the AI draft: drops unknown signal ids, caps evidence level, creates nothing", async () => {
    const db = await testDb();
    const a = await seedSignal(db, { headline: "Publisher launches integrity screening", url: "https://a.example.org/2", embedding: [1, 0] });
    const b = await seedSignal(db, { headline: "Another publisher adopts screening", url: "https://b.example.org/2", embedding: [0.8, 0.2] });
    const ghost = "11111111-1111-1111-1111-111111111111";
    const provider = fakeProvider({
      explore: () => ({
        customer_segments: ["Society publishers"],
        problem_hypotheses: ["Editors cannot screen at scale; see https://evil.example.com/x"],
        demand_evidence: [{ description: "Two launches", signal_id: b }, { description: "Invented", signal_id: ghost }],
        assumptions: [{ statement: "Editors will pay", risk: "value" }],
        uncertainties: ["Budget owner"],
        validation_steps: ["Interview five editors"],
        draft: { ...emptyBrief(a), name: "Integrity screening service", customer_problem: "Screening is manual", supporting_signal_ids: [ghost, b], evidence_level: 3,
          evidence_of_demand: [{ type: "other", description: "x", signal_id: ghost }], matches_existing_opportunity_id: ghost },
      }),
    });
    const settings = await getAllSettings(db);
    const r = await exploreSignal(db, a, { provider, settings });
    expect(provider.calls).toEqual(["explore"]);
    expect(r?.error).toBeNull();
    const an = r!.analysis!;
    expect(an.demand_evidence.map((d) => d.signal_id)).toEqual([b, null]);
    expect(an.draft.supporting_signal_ids.sort()).toEqual([a, b].sort());
    expect(an.draft.supporting_signal_ids).not.toContain(ghost);
    expect(an.draft.evidence_of_demand[0].signal_id).toBeNull();
    expect(an.draft.matches_existing_opportunity_id).toBeNull();
    expect(an.draft.evidence_level).toBeLessThanOrEqual(3);
    expect(an.problem_hypotheses[0]).not.toContain("evil.example.com");
    expect((await db.query("select 1 from opportunities")).rows).toHaveLength(0);
  });
});
