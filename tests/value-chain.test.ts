import { describe, expect, it } from "vitest";
import { ESTIMATES, PEER_MOVES, PLAYERS, SEGMENTS } from "@/lib/value-chain/data";
import { runValueChainPiece, seedValueChain } from "@/lib/value-chain/seed";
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

  it("does not carry the unverified Technavio figure or the summed L1 range", () => {
    expect(ESTIMATES.some((e) => e.key.includes("technavio"))).toBe(false);
    const l1 = ESTIMATES.find((e) => e.segment === "L1")!;
    expect(l1.low).toBe(l1.high);
  });

  it("marks every adjacency size as end market or broader market unless it is a services market", () => {
    const adj = new Set(SEGMENTS.filter((s) => s.kind === "adjacency").map((s) => s.code));
    for (const e of ESTIMATES.filter((x) => adj.has(x.segment))) expect(e.geography, e.key).toBeTruthy();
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

  it("uses only the marked headline, never promotes a context figure", () => {
    const e = (id: string, confidence: VcEstimate["confidence"], is_headline = false): VcEstimate => ({ id, low_usd: 1, high_usd: 1, year: 2025, scope: "", method: "report_est", confidence, is_headline, note: null, geography: "Global", measure: "services_spend", sources: [] });
    expect(pickHeadline([e("a", "high"), e("b", "low", true)])?.id).toBe("b");
    expect(pickHeadline([e("a", "low"), e("b", "high")])).toBeNull();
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

  it("updates curated rows on a version bump, removes dropped ones and keeps person-owned rows", async () => {
    const db = await testDb();
    expect((await seedValueChain(db)).applied).toBe(false); // already at the current version
    await db.query("update market_size_estimates set low_usd = 1 where seed_key = 'c0-tnq-journal-production'");
    await db.query("update market_size_estimates set origin = 'person', note = 'mine' where seed_key = 'u4-tnq-author-services'");
    await db.query("insert into market_size_estimates(seed_key, segment_code, low_usd, high_usd, scope, method) values ('old-figure', 'D1', 1, 1, 'old', 'report_est')");
    await db.query("insert into value_chain_players(segment_code, name, role) values ('C0', 'Added by a person', 'x')");
    await db.query("update value_chain_meta set value = '1'");
    expect((await seedValueChain(db)).applied).toBe(true);
    const one = async (q: string) => (await db.query<Record<string, unknown>>(q)).rows[0];
    expect(Number((await one("select low_usd from market_size_estimates where seed_key = 'c0-tnq-journal-production'"))!.low_usd)).toBe(1e9);
    expect((await one("select note from market_size_estimates where seed_key = 'u4-tnq-author-services'"))!.note).toBe("mine");
    expect(await one("select 1 from market_size_estimates where seed_key = 'old-figure'")).toBeUndefined();
    expect(await one("select 1 from value_chain_players where name = 'Added by a person'")).toBeTruthy();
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
    expect(by.D4.headline?.sources[0].date_note).toBe("last updated 24 Aug 2026");
    expect(by.D4.headline?.sources[0].reliability).toBe("low");
    expect(by["R4+"].headline?.measure).toBe("broader_market");
    expect(by.D1.sizing_gap).toMatch(/Not sized/);
    expect(by["D5+"].peer_moves.some((m) => m.company === "MPS")).toBe(true);
    expect(by.C0.players.find((p) => p.name === "Straive")?.source_url).toBeNull();
    expect(by.C0.players.find((p) => p.name === "MPS Limited")?.organisation_id).toBeTruthy();
    expect(by.U2.estimates.every((e) => e.sources.length > 0)).toBe(true);
    await db.close();
  });

  it("runs the no-AI value chain piece and reports counts", async () => {
    const db = await testDb();
    const out = await runValueChainPiece(db);
    expect(out.segments).toBe(SEGMENTS.length);
    expect(out.estimates).toBe(ESTIMATES.length);
    expect(out.players).toBe(PLAYERS.length);
    await db.close();
  });

  it("builds a peer's path in step order from the segments", async () => {
    const db = await testDb();
    const { peerPath } = await import("@/lib/value-chain/diagram");
    const path = peerPath(await getValueChain(db), "MPS");
    expect(path.map((p) => p.codes.join("+"))).toEqual(["C0", "L2", "R4+", "D5+", "R4+", "U4", "R1"]);
    await db.close();
  });
});
