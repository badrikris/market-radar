import { describe, expect, it } from "vitest";
import { makeUser, testDb } from "./helpers";
import { seedSignal } from "./intelligence.fixtures";
import { getCompanyProfile, listCompanies } from "@/lib/intel/companies";
import { follow } from "@/lib/feed/service";

describe("company profiles", () => {
  it("lists every organisation with counts taken from collected signals", async () => {
    const db = await testDb();
    const u = await makeUser(db, "pm@example.com");
    const a = await seedSignal(db, { headline: "Elsevier launches AI review tool", url: "https://news.example.org/a", orgs: ["Elsevier"], themes: ["peer_review_innovation"], daysAgo: 2 });
    await seedSignal(db, { headline: "Elsevier and Wiley sign deal", url: "https://news.example.org/b", orgs: ["Elsevier", "Wiley"], category: "partnership", daysAgo: 200 });
    await db.query("update market_signals set value_chain_stages = '{peer_review}' where id = $1", [a]);
    await db.query("insert into organisations(name, slug, discovered, on_watchlist) values ('Tiny Startup', 'tiny-startup', true, false)");

    const list = await listCompanies(db, u.id);
    const total = (await db.query<{ n: number }>("select count(*)::int as n from organisations")).rows[0].n;
    expect(list).toHaveLength(total);
    const els = list.find((c) => c.name === "Elsevier")!;
    expect(els.signals_total).toBe(2);
    expect(els.signals_90d).toBe(1);
    expect(els.latest?.headline).toBe("Elsevier launches AI review tool");
    expect(els.themes).toEqual(["peer_review_innovation"]);
    expect(els.stages).toEqual(["peer_review"]);
    const tiny = list.find((c) => c.slug === "tiny-startup")!;
    expect(tiny).toMatchObject({ signals_total: 0, latest: null, discovered: true, on_watchlist: false, themes: [], stages: [] });
    // Watchlist organisations come before others.
    expect(list.findIndex((c) => !c.on_watchlist)).toBeGreaterThan(list.findIndex((c) => c.name === "Elsevier"));
  });

  it("builds a profile by slug with stats, stages, sources and 12 months of activity", async () => {
    const db = await testDb();
    const u = await makeUser(db, "pm@example.com");
    const a = await seedSignal(db, { headline: "Wiley pilots reviewer matching", url: "https://one.example.org/a", orgs: ["Wiley"], daysAgo: 5 });
    await seedSignal(db, { headline: "Wiley raises prices", url: "https://two.example.com/b", orgs: ["Wiley"], category: "pricing", daysAgo: 40 });
    await seedSignal(db, { headline: "Elsevier only", url: "https://two.example.com/c", orgs: ["Elsevier"], daysAgo: 1 });
    await db.query("update market_signals set value_chain_stages = '{peer_review,editorial_screening}' where id = $1", [a]);
    const slug = (await db.query<{ slug: string }>("select slug from organisations where name = 'Wiley'")).rows[0].slug;
    await follow(db, u.id, "organisation", "Wiley", true);

    const p = (await getCompanyProfile(db, u.id, slug))!;
    expect(p.organisation.name).toBe("Wiley");
    expect(p.following).toBe(true);
    expect(p.stats).toMatchObject({ signals_total: 2, signals_90d: 2, sources: 2 });
    expect(p.categories.map((c) => c.category).sort()).toEqual(["pricing", "product"]);
    expect(p.stages.map((s) => s.stage).sort()).toEqual(["editorial_screening", "peer_review"]);
    expect(p.sources.map((s) => s.source_name).sort()).toEqual(["one.example.org", "two.example.com"]);
    expect(p.financial.map((f) => f.headline)).toEqual(["Wiley raises prices"]);
    expect(p.activity).toHaveLength(12);
    expect(p.activity.reduce((n, m) => n + m.n, 0)).toBe(2);
    expect(p.timeline.every((s) => s.headline.startsWith("Wiley"))).toBe(true);
  });

  it("returns null for unknown or malformed slugs", async () => {
    const db = await testDb();
    const u = await makeUser(db, "pm@example.com");
    expect(await getCompanyProfile(db, u.id, "no-such-company")).toBeNull();
    expect(await getCompanyProfile(db, u.id, "'; drop table organisations; --")).toBeNull();
  });
});
