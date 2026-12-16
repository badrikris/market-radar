import { describe, expect, it } from "vitest";
import { deps, fakeFetch, testDb } from "./helpers";
import { runPipeline } from "@/lib/pipeline/runner";
import { availablePieces } from "@/lib/pipeline/piece-runners";
import { seedValueChain } from "@/lib/value-chain/seed";

const NOW = new Date("2026-12-16T06:00:00Z");

describe("built-in run pieces (no AI)", () => {
  it("value chain and resources are runnable", () => {
    expect(availablePieces()).toEqual(["feed", "value_chain", "market_sizing"]);
  });

  it("value chain piece re-applies curated data without touching the feed", async () => {
    const db = await testDb();
    await seedValueChain(db);
    await db.query("delete from value_chain_players where seed_key is not null and segment_code = 'C0'");
    const fetch = fakeFetch({});
    const out = await runPipeline(db, { kind: "manual", trigger: "manual", slotKey: "m:vc", pieces: ["value_chain"] }, deps(fetch, { now: () => NOW }));
    expect(out.status).toBe("succeeded");
    expect(fetch.calls).toHaveLength(0);
    const n = (await db.query<{ n: number }>("select count(*)::int as n from value_chain_players where segment_code = 'C0'")).rows[0].n;
    expect(n).toBeGreaterThan(0);
  });

  it("resources piece checks each safe source and player link once and reports failures", async () => {
    const db = await testDb();
    await seedValueChain(db);
    await db.query("delete from value_chain_players");
    await db.query("delete from market_size_sources");
    const seg = (await db.query<{ code: string }>("select code from value_chain_segments order by sort_order limit 1")).rows[0].code;
    await db.query(
      `insert into market_size_sources(segment_code, title, url, source_type) values
        ($1, 'Good', 'https://good.example.org/a', 'press'),
        ($1, 'Good again', 'https://good.example.org/a', 'press'),
        ($1, 'Gone', 'https://gone.example.org/b', 'press'),
        ($1, 'Unsafe', 'javascript:alert(1)', 'press'),
        ($1, 'Internal', null, 'internal_estimate')`, [seg]);
    await db.query("insert into value_chain_players(segment_code, name, role, source_url) values ($1, 'P', 'r', 'https://good.example.org/a')", [seg]);
    const fetch = fakeFetch({ "https://good.example.org/a": { status: 200 } });
    const out = await runPipeline(db, { kind: "manual", trigger: "manual", slotKey: "m:ms", pieces: ["market_sizing"] }, deps(fetch, { now: () => NOW }));
    expect(out.status).toBe("succeeded");
    expect(fetch.calls.filter((c) => c.includes("good.example.org"))).toEqual(["HEAD https://good.example.org/a"]);
    expect(fetch.calls.some((c) => c.includes("javascript"))).toBe(false);
    const step = (await db.query<{ output: { checked: number; ok: number; skipped: number; broken: { url: string; usedBy: string[] }[] } }>(
      "select output from agent_steps where agent = 'market_sizing' and step = 'run'")).rows[0];
    expect(step.output.checked).toBe(2);
    expect(step.output.ok).toBe(1);
    expect(step.output.skipped).toBe(1);
    expect(step.output.broken.map((b) => b.url)).toEqual(["https://gone.example.org/b"]);
    expect(Number((await db.query<{ n: number }>("select count(*)::int as n from market_signals")).rows[0].n)).toBe(0);
  });
});
