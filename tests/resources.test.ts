import { describe, expect, it } from "vitest";
import { testDb } from "./helpers";
import { getResourcesPage, SOURCE_TYPE_LABEL, groupResources, type ResourceEstimate, type ResourceSegment, type ResourceSource } from "@/lib/resources/queries";

const seg = (code: string, kind: "value_chain" | "adjacency", sort_order: number): ResourceSegment => ({ code, name: `Segment ${code}`, kind, direction: null, sort_order });
const est = (id: string, segment_code: string, extra: Partial<ResourceEstimate> = {}): ResourceEstimate => ({ id, segment_code, low_usd: 9e8, high_usd: 1.1e9, year: 2025, scope: null, method: "our_est", is_headline: true, confidence: null, ...extra });
const src = (id: string, segment_code: string, extra: Partial<ResourceSource> = {}): ResourceSource => ({
  id,
  segment_code,
  estimate_id: null,
  title: `Source ${id}`,
  publisher: "Publisher",
  url: "https://example.org/report",
  published_on: "2025-03-01",
  accessed_on: "2026-12-01",
  source_type: "market_report",
  quoted_figure: null,
  usage_note: null,
  ...extra,
});

describe("groupResources", () => {
  const segments = [seg("U4", "adjacency", 4), seg("C0", "value_chain", 2), seg("S1", "value_chain", 1), seg("D1", "adjacency", 5)];
  const estimates = [est("e1", "C0"), est("e2", "U4"), est("e3", "S1")];
  const sources = [
    src("a", "C0", { estimate_id: "e1", source_type: "internal_estimate", url: null }),
    src("b", "C0", { estimate_id: "e1", source_type: "annual_report", quoted_figure: "Rs 463.5 cr" }),
    src("c", "U4", { estimate_id: "e2", source_type: "press" }),
  ];

  it("orders value chain segments before adjacencies and hides segments with nothing to show", () => {
    const page = groupResources(segments, estimates, sources);
    // S1 has an unsourced estimate, so it stays visible; D1 has neither sources nor sizes.
    expect(page.groups.map((g) => g.segment.code)).toEqual(["S1", "C0", "U4"]);
    expect(page.groups[0].unsourcedEstimates.map((e) => e.id)).toEqual(["e3"]);
  });

  it("links each source to the estimate it supports and sorts published sources first", () => {
    const c0 = groupResources(segments, estimates, sources).groups.find((g) => g.segment.code === "C0")!;
    expect(c0.sources.map((s) => s.id)).toEqual(["b", "a"]);
    expect(c0.sources[0].estimate?.id).toBe("e1");
    expect(c0.unsourcedEstimates).toEqual([]);
  });

  it("counts gaps a reviewer should check", () => {
    const t = groupResources(segments, estimates, sources).totals;
    expect(t).toMatchObject({ sources: 3, segmentsWithSources: 2, withoutLink: 1, internalOnly: 0, unsourcedEstimates: 1 });
    expect(t.byType).toEqual({ internal_estimate: 1, annual_report: 1, press: 1 });
  });

  it("flags segments that rest on internal estimates only", () => {
    const t = groupResources(segments, estimates, [src("a", "C0", { source_type: "internal_estimate" })]).totals;
    expect(t.internalOnly).toBe(1);
  });

  it("lists a source under the segment of the estimate it supports", () => {
    const page = groupResources(segments, estimates, [src("x", "C0", { estimate_id: "e2" })]);
    expect(page.groups.find((g) => g.segment.code === "U4")?.sources.map((s) => s.id)).toEqual(["x"]);
    expect(page.groups.find((g) => g.segment.code === "C0")?.sources ?? []).toEqual([]);
  });

  it("counts unsafe URLs as missing links and sorts unknown types last", () => {
    const page = groupResources(segments, estimates, [src("u", "C0", { source_type: "blog", url: "javascript:alert(1)" }), src("k", "C0")]);
    expect(page.totals.withoutLink).toBe(1);
    expect(page.groups.find((g) => g.segment.code === "C0")?.sources.map((s) => s.id)).toEqual(["k", "u"]);
  });

  it("filters by type, segment and text, and ignores unknown types", () => {
    expect(groupResources(segments, estimates, sources, { type: "press" }).groups.map((g) => g.segment.code)).toEqual(["U4"]);
    expect(groupResources(segments, estimates, sources, { segment: "C0" }).groups.map((g) => g.segment.code)).toEqual(["C0"]);
    expect(groupResources(segments, estimates, sources, { q: "463.5" }).totals.sources).toBe(1);
    expect(groupResources(segments, estimates, sources, { type: "'; drop table" }).totals.sources).toBe(3);
  });
});

/** Removes the value chain tables if the migration created them, so each test controls the schema it reads. */
async function bareDb() {
  const db = await testDb({ seed: false });
  await db.exec("drop table if exists market_size_sources, market_size_estimates, value_chain_players, value_chain_peer_moves, value_chain_meta, value_chain_segments cascade");
  return db;
}

describe("getResourcesPage", () => {
  it("reports the tables as unavailable before the value chain migration runs", async () => {
    const db = await bareDb();
    const page = await getResourcesPage(db);
    expect(page.available).toBe(false);
    expect(page.missing).toContain("market_size_sources.title");
    expect(page.groups).toEqual([]);
  });

  it("reads sources from the value chain tables", async () => {
    const db = await bareDb();
    // Minimal stand-ins for the value chain migration, with the agreed columns.
    await db.exec(`
      create table value_chain_segments (code text primary key, name text not null, kind text not null, direction text, sort_order int not null default 0);
      create table market_size_estimates (id uuid primary key default gen_random_uuid(), segment_code text not null references value_chain_segments(code), low_usd numeric, high_usd numeric, year int, scope text, method text, is_headline boolean not null default false);
      create table market_size_sources (id uuid primary key default gen_random_uuid(), estimate_id uuid references market_size_estimates(id), segment_code text not null references value_chain_segments(code), title text not null, publisher text, url text, published_on date, accessed_on date, source_type text not null, quoted_figure text, usage_note text);
    `);
    await db.query("insert into value_chain_segments(code, name, kind, sort_order) values ('D4','Rights, licensing and AI licensing','adjacency',9)");
    const e = await db.query<{ id: string }>("insert into market_size_estimates(segment_code, low_usd, high_usd, year, method, is_headline) values ('D4', 2300000000, 3000000000, 2025, 'report_est', true) returning id");
    await db.query("insert into market_size_sources(estimate_id, segment_code, title, publisher, url, published_on, source_type, quoted_figure) values ($1,'D4','AI training data licensing market','Fact.MR','https://www.factmr.com/','2025-01-15','market_report','US$2.3-3.0B')", [e.rows[0].id]);

    const page = await getResourcesPage(db);
    expect(page.available).toBe(true);
    expect(page.groups).toHaveLength(1);
    const s = page.groups[0].sources[0];
    expect(s).toMatchObject({ title: "AI training data licensing market", published_on: "2025-01-15", accessed_on: null, source_type: "market_report" });
    expect(s.estimate).toMatchObject({ low_usd: 2.3e9, high_usd: 3e9, year: 2025, confidence: null });
  });

  it("names missing columns instead of failing", async () => {
    const db = await bareDb();
    await db.exec(`
      create table value_chain_segments (code text primary key, name text not null, kind text not null, direction text, sort_order int not null default 0);
      create table market_size_estimates (id uuid primary key, segment_code text, low_usd numeric, high_usd numeric, year int, scope text, method text, is_headline boolean);
      create table market_size_sources (id uuid primary key, estimate_id uuid, segment_code text, title text, url text, published_on date, accessed_on date, source_type text, quoted_figure text, usage_note text);
    `);
    const page = await getResourcesPage(db);
    expect(page).toMatchObject({ available: false, missing: ["market_size_sources.publisher"] });
  });

  it("shows only accepted estimates and their sources when the table tracks review status", async () => {
    const db = await bareDb();
    await db.exec(`
      create table value_chain_segments (code text primary key, name text not null, kind text not null, direction text, sort_order int not null default 0);
      create table market_size_estimates (id uuid primary key default gen_random_uuid(), segment_code text not null, low_usd numeric, high_usd numeric, year int, scope text, method text, is_headline boolean not null default false, confidence text, review_status text not null default 'proposed');
      create table market_size_sources (id uuid primary key default gen_random_uuid(), estimate_id uuid, segment_code text not null, title text not null, publisher text, url text, published_on date, accessed_on date, source_type text not null, quoted_figure text, usage_note text);
      insert into value_chain_segments(code, name, kind) values ('D5+','Hosting and content platforms','adjacency');
    `);
    const ok = await db.query<{ id: string }>("insert into market_size_estimates(segment_code, low_usd, high_usd, confidence, review_status) values ('D5+', 4e8, 4e8, 'medium', 'accepted') returning id");
    const no = await db.query<{ id: string }>("insert into market_size_estimates(segment_code, low_usd, high_usd, review_status) values ('D5+', 9e9, 9e9, 'proposed') returning id");
    await db.query("insert into market_size_sources(estimate_id, segment_code, title, source_type) values ($1,'D5+','Accepted source','press'), ($2,'D5+','Proposed source','press')", [ok.rows[0].id, no.rows[0].id]);
    const page = await getResourcesPage(db);
    expect(page.groups[0].estimates.map((e) => e.confidence)).toEqual(["medium"]);
    expect(page.groups[0].sources.map((s) => s.title)).toEqual(["Accepted source"]);
  });

  it("reads the seeded value chain data with dates, reliability, geography and measure", async () => {
    const db = await testDb();
    const page = await getResourcesPage(db);
    expect(page.available).toBe(true);
    expect(page.totals.sources).toBeGreaterThan(0);
    expect(page.totals.unsourcedEstimates).toBe(0);
    const all = page.groups.flatMap((g) => g.sources);
    // Every source sits under the segment of the estimate it supports.
    for (const g of page.groups) for (const s of g.sources) expect(s.estimate?.segment_code ?? g.segment.code).toBe(g.segment.code);
    expect(all.some((s) => s.date_note)).toBe(true);
    expect(all.some((s) => s.reliability)).toBe(true);
    expect(page.groups.flatMap((g) => g.estimates).some((e) => e.measure && e.measure !== "services_spend")).toBe(true);
  });
});

it("labels internal estimates as TNQ estimates", () => {
  expect(SOURCE_TYPE_LABEL.internal_estimate).toBe("TNQ estimate");
  expect(SOURCE_TYPE_LABEL.market_report).toBe("Market report");
});
