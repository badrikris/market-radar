import { describe, expect, it } from "vitest";
import { ESTIMATES, PEER_MOVES, PLAYERS, SEGMENTS } from "@/lib/value-chain/data";
import { seedValueChain } from "@/lib/value-chain/seed";
import { getValueChain, pickHeadline, type VcEstimate } from "@/lib/value-chain/queries";
import { formatUsdRange, isStale } from "@/lib/value-chain/format";
import { testDb } from "./helpers";

describe("value chain data", () => {
  it("covers every code in the adjacency matrix", () => {
    const codes = SEGMENTS.map((s) => s.code).sort();
    expect(codes).toEqual(["C0", "D1", "D2", "D3", "D4", "D5+", "L1", "L2", "L3", "R1", "R2", "R3", "R4+", "R5+", "U1", "U2", "U3", "U4"].sort());
  });

  it("gives every estimate at least one source with a quoted figure", () => {
    for (const e of ESTIMATES) {
      expect(e.sources.length, e.key).toBeGreaterThan(0);
      for (const s of e.sources) {
        expect(s.quoted, s.key).toBeTruthy();
        if (s.type !== "internal_estimate") expect(s.url, s.key).toMatch(/^https:\/\//);
      }
    }
  });

  it("has at most one headline per segment and a size or player for every segment", () => {
    for (const seg of SEGMENTS) {
      expect(ESTIMATES.filter((e) => e.segment === seg.code && e.headline).length, seg.code).toBeLessThanOrEqual(1);
      expect(PLAYERS.some((p) => p.segment === seg.code), seg.code).toBe(true);
    }
  });

  it("only references known segment codes", () => {
    const codes = new Set(SEGMENTS.map((s) => s.code));
    for (const e of ESTIMATES) expect(codes.has(e.segment), e.key).toBe(true);
    for (const p of PLAYERS) expect(codes.has(p.segment), p.name).toBe(true);
    for (const m of PEER_MOVES) for (const c of m.codes) expect(codes.has(c), `${m.company} ${c}`).toBe(true);
  });

  it("labels the general AI licensing figure as general, not the STM headline", () => {
    const factmr = ESTIMATES.find((e) => e.key === "d4-factmr-ai-licensing")!;
    expect(factmr.headline).toBe(false);
    expect(factmr.scope.toLowerCase()).toContain("general");
    expect(ESTIMATES.some((e) => e.segment === "U3" && e.low !== null && e.low > 1e9)).toBe(false);
  });

  it("keeps players free of duplicates within a segment", () => {
    const keys = PLAYERS.map((p) => `${p.segment}:${p.name}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("value chain formatting", () => {
  it("formats single values and ranges", () => {
    expect(formatUsdRange(1e9, 1e9)).toBe("$1B");
    expect(formatUsdRange(2.3e9, 3e9)).toBe("$2.3–3B");
    expect(formatUsdRange(155e6, 155e6)).toBe("$155M");
    expect(formatUsdRange(350e6, 1.75e9)).toBe("$350M–$1.75B");
    expect(formatUsdRange(462.32e6, null)).toBe("$462M");
    expect(formatUsdRange(null, null)).toBeNull();
  });

  it("flags figures older than three years", () => {
    const now = new Date("2026-12-15T00:00:00Z");
    expect(isStale(2022, now)).toBe(true);
    expect(isStale(2023, now)).toBe(false);
    expect(isStale(null, now)).toBe(false);
  });

  it("prefers the marked headline, else the highest confidence", () => {
    const e = (id: string, confidence: VcEstimate["confidence"], is_headline = false): VcEstimate => ({ id, low_usd: 1, high_usd: 1, year: 2025, scope: "", method: "report_est", confidence, is_headline, note: null, sources: [] });
    expect(pickHeadline([e("a", "high"), e("b", "low", true)])?.id).toBe("b");
    expect(pickHeadline([e("a", "low"), e("b", "high")])?.id).toBe("b");
    expect(pickHeadline([])).toBeNull();
  });
});

describe("value chain seed and query", () => {
  it("seeds idempotently and links every source to its estimate", async () => {
    const db = await testDb();
    await seedValueChain(db);
    const n = async (t: string) => (await db.query<{ n: number }>(`select count(*)::int as n from ${t}`)).rows[0].n;
    expect(await n("value_chain_segments")).toBe(SEGMENTS.length);
    expect(await n("market_size_estimates")).toBe(ESTIMATES.length);
    expect(await n("market_size_sources")).toBe(ESTIMATES.reduce((a, e) => a + e.sources.length, 0));
    expect(await n("value_chain_players")).toBe(PLAYERS.length);
    expect((await db.query<{ n: number }>("select count(*)::int as n from market_size_sources where estimate_id is null")).rows[0].n).toBe(0);
    await db.close();
  });

  it("does not overwrite an admin edit on reseed", async () => {
    const db = await testDb();
    await db.query("update value_chain_segments set name = 'Edited' where code = 'C0'");
    await seedValueChain(db);
    expect((await db.query<{ name: string }>("select name from value_chain_segments where code = 'C0'")).rows[0].name).toBe("Edited");
    await db.close();
  });

  it("returns segments with headline, sources, players, peer moves and gaps; hides proposed estimates", async () => {
    const db = await testDb();
    await db.query("insert into market_size_estimates(segment_code, low_usd, high_usd, scope, method, origin, review_status) values ('D1', 1, 2, 'agent guess', 'top_down', 'agent', 'proposed')");
    await db.query("update value_chain_players set source_url = 'javascript:alert(1)' where segment_code = 'C0' and name = 'Straive'");
    const chain = await getValueChain(db);
    const by = Object.fromEntries(chain.map((s) => [s.code, s]));
    expect(by.C0.headline?.low_usd).toBe(1e9);
    expect(by.C0.headline?.sources[0].url).toBeNull();
    expect(by.D4.headline?.sources[0].url).toMatch(/^https:\/\/straitsresearch\.com/);
    expect(by.D1.estimates).toHaveLength(0);
    expect(by.D1.sizing_gap).toMatch(/Not sized/);
    expect(by["D5+"].peer_moves.some((m) => m.company === "MPS")).toBe(true);
    expect(by.C0.players.find((p) => p.name === "Straive")?.source_url).toBeNull();
    expect(by.C0.players.find((p) => p.name === "MPS Limited")?.organisation_id).toBeTruthy();
    expect(by.U2.estimates.every((e) => e.sources.length > 0)).toBe(true);
    await db.close();
  });
});
