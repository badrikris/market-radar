import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { makeUser, testDb } from "./helpers";
import { seedSignal } from "./intelligence.fixtures";
import { findCompanySlug, findSlugByAliasSlug, getCompanyProfile, listCompanies } from "@/lib/intel/companies";
import { updateOrganisation } from "@/lib/admin/service";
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

  it("counts by date reported, so a future event date is not the latest or recent", async () => {
    const db = await testDb();
    const u = await makeUser(db, "pm@example.com");
    const now = new Date("2026-12-15T06:00:00Z");
    const past = await seedSignal(db, { headline: "Wiley old news", url: "https://a.example.org/1", orgs: ["Wiley"] });
    const future = await seedSignal(db, { headline: "Wiley announces 2027 conference", url: "https://a.example.org/2", orgs: ["Wiley"] });
    await db.query("update market_signals set publication_date = '2026-12-10T00:00Z', discovered_at = '2026-12-10T00:00Z', event_date = '2026-12-10T00:00Z' where id = $1", [past]);
    await db.query("update market_signals set publication_date = '2026-08-01T00:00Z', discovered_at = '2026-08-01T00:00Z', event_date = '2027-03-10T00:00Z' where id = $1", [future]);
    const p = (await getCompanyProfile(db, u.id, "wiley", now))!;
    expect(p.stats.signals_90d).toBe(1);
    expect(p.stats.last_seen?.slice(0, 10)).toBe("2026-12-10");
    expect(p.timeline[0].headline).toBe("Wiley old news");
    expect(p.activity.reduce((n, m) => n + m.n, 0)).toBe(2);
  });

  it("buckets months in India time", async () => {
    const db = await testDb();
    const u = await makeUser(db, "pm@example.com");
    const id = await seedSignal(db, { headline: "Wiley late-night news", url: "https://a.example.org/3", orgs: ["Wiley"] });
    // 30 Nov 20:00 UTC is 1 Dec 01:30 in India, which is how the date is shown.
    await db.query("update market_signals set publication_date = '2026-11-30T20:00Z', discovered_at = '2026-11-30T20:00Z', event_date = null where id = $1", [id]);
    const p = (await getCompanyProfile(db, u.id, "wiley", new Date("2026-12-15T06:00:00Z")))!;
    expect(p.activity.at(-1)).toEqual({ month: "2026-12", n: 1 });
    expect(p.activity.at(-2)).toEqual({ month: "2026-11", n: 0 });
    expect(p.activity[0].month).toBe("2026-01");
  });

  it("counts signals stored under an alias and keeps history after a rename", async () => {
    const db = await testDb();
    const u = await makeUser(db, "pm@example.com");
    await seedSignal(db, { headline: "Elsevier news", url: "https://a.example.org/4", orgs: ["Elsevier"] });
    await seedSignal(db, { headline: "Editorial Manager update", url: "https://a.example.org/5", orgs: ["Editorial Manager"] });
    const org = (await db.query<{ id: string; aliases: string[] }>("select id, aliases from organisations where name = 'Elsevier'")).rows[0];
    expect(org.aliases).toContain("Editorial Manager");
    expect((await getCompanyProfile(db, u.id, "elsevier"))!.stats.signals_total).toBe(2);
    expect((await listCompanies(db, u.id)).find((c) => c.name === "Elsevier")!.signals_total).toBe(2);

    await follow(db, u.id, "organisation", "Elsevier", true);
    await updateOrganisation(db, org.id, { name: "Elsevier B.V." });
    const renamed = (await getCompanyProfile(db, u.id, "elsevier-b-v"))!;
    expect(renamed.following).toBe(true);
    expect(await getCompanyProfile(db, u.id, "elsevier")).toBeNull();
    expect(await findSlugByAliasSlug(db, "elsevier")).toBe("elsevier-b-v");
    expect(renamed.organisation.aliases).toContain("Elsevier");
    expect(renamed.stats.signals_total).toBe(2);
  });

  it("finds a profile from a name or alias, ignoring case", async () => {
    const db = await testDb();
    expect(await findCompanySlug(db, "elsevier")).toBe("elsevier");
    expect(await findCompanySlug(db, "editorial manager")).toBe("elsevier");
    expect(await findCompanySlug(db, "Nobody Inc")).toBeNull();
  });

  it("attributes ScholarOne to Silverchair, and drops the Informa and Newgen Software aliases", async () => {
    const db = await testDb();
    const rows = (await db.query<{ name: string; aliases: string[] }>("select name, aliases from organisations where name in ('Clarivate','Silverchair','Taylor & Francis','Newgen KnowledgeWorks')")).rows;
    const a = Object.fromEntries(rows.map((r) => [r.name, r.aliases]));
    expect(a["Silverchair"]).toContain("ScholarOne");
    expect(a["Clarivate"]).not.toContain("ScholarOne");
    expect(a["Taylor & Francis"]).not.toContain("Informa");
    expect(a["Newgen KnowledgeWorks"]).not.toContain("Newgen Software");
    expect(await findCompanySlug(db, "ScholarOne")).toBe("silverchair");
  });

  it("the alias migration fixes a database seeded with the old aliases", async () => {
    const db = await testDb();
    await db.query("update organisations set aliases = aliases || array['ScholarOne'] where name = 'Clarivate'");
    await db.query("update organisations set aliases = '{}' where name = 'Silverchair'");
    await db.query("update organisations set aliases = aliases || array['Informa'] where name = 'Taylor & Francis'");
    const sql = readFileSync(join(process.cwd(), "db/migrations/0007_company_alias_fixes.sql"), "utf8");
    await db.exec(sql);
    await db.exec(sql);
    const a = Object.fromEntries((await db.query<{ name: string; aliases: string[] }>("select name, aliases from organisations")).rows.map((r) => [r.name, r.aliases]));
    expect(a["Clarivate"]).not.toContain("ScholarOne");
    expect(a["Silverchair"]).toEqual(["ScholarOne"]);
    expect(a["Taylor & Francis"]).not.toContain("Informa");
  });
});
