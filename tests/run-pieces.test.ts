import { describe, expect, it } from "vitest";
import { addFeed, deps, fakeFetch, longText, rss, testDb } from "./helpers";
import { runPipeline } from "@/lib/pipeline/runner";
import { availablePieces } from "@/lib/pipeline/piece-runners";
import { parsePieces } from "@/lib/pipeline/pieces";
import type { RunContext } from "@/lib/pipeline/context";

const NOW = new Date("2026-12-15T06:00:00Z");
const FEED_URL = "https://feeds.example.org/pub.xml";

function feedFetch() {
  return fakeFetch({
    [FEED_URL]: { contentType: "application/rss+xml", body: rss([
      { title: "Elsevier launches AI peer review assistant for journal editors", link: "https://news.example.org/elsevier-ai-review", description: longText("Elsevier launched an AI assistant for peer review."), pubDate: new Date(NOW.getTime() - 86_400_000).toUTCString() },
    ]) },
  });
}

async function setup() {
  const db = await testDb();
  await addFeed(db, "Publishing Feed", FEED_URL);
  return db;
}

const runRow = (db: Awaited<ReturnType<typeof testDb>>, id: string) =>
  db.query<{ status: string; pieces: string[] | null; lookback_to: string | null; stats: { stagesSkipped: string[] } }>("select status, pieces, lookback_to, stats from agent_runs where id = $1", [id]).then((r) => r.rows[0]);

describe("run pieces (Run now toggles)", () => {
  it("parses piece lists and rejects unknown names", () => {
    expect(parsePieces("value_chain, feed")).toEqual(["feed", "value_chain"]);
    expect(parsePieces("")).toEqual([]);
    expect(() => parsePieces("feed,briefing")).toThrow(/Unknown run piece: briefing/);
  });

  it("lists the feed plus every piece that has code", () => {
    expect(availablePieces({})).toEqual(["feed"]);
    expect(availablePieces({ market_sizing: async () => null, value_chain: async () => null })).toEqual(["feed", "value_chain", "market_sizing"]);
  });

  it("runs only the selected piece and leaves the market feed untouched", async () => {
    const db = await setup();
    const fetch = feedFetch();
    const calls: string[] = [];
    const out = await runPipeline(db, { kind: "manual", trigger: "manual", slotKey: "m:vc", pieces: ["value_chain"] }, deps(fetch, {
      now: () => NOW,
      pieceRunners: { value_chain: async (ctx: RunContext) => { calls.push(ctx.runId); return { ok: true }; } },
    }));
    expect(out.status).toBe("succeeded");
    expect(calls).toHaveLength(1);
    expect(fetch.calls).toHaveLength(0); // no source was collected
    expect(Number((await db.query<{ n: number }>("select count(*)::int as n from market_signals")).rows[0].n)).toBe(0);
    expect(Number((await db.query<{ n: number }>("select count(*)::int as n from briefings")).rows[0].n)).toBe(0);
    const run = await runRow(db, out.status === "skipped" ? "" : out.runId);
    expect(run.pieces).toEqual(["value_chain"]);
    expect(run.lookback_to).toBeNull(); // the next feed run still starts where the last feed run ended
    const steps = (await db.query<{ agent: string; status: string }>("select agent, status from agent_steps where run_id = $1", [calls[0]])).rows;
    expect(steps).toContainEqual({ agent: "value_chain", status: "ok" });
  });

  it("a piece-only run does not move the feed's look-back window", async () => {
    const db = await setup();
    await runPipeline(db, { kind: "manual", trigger: "manual", slotKey: "m:vc", pieces: ["value_chain"] }, deps(feedFetch(), { now: () => NOW, pieceRunners: { value_chain: async () => null } }));
    const out = await runPipeline(db, { kind: "manual", trigger: "manual", slotKey: "m:feed", pieces: ["feed"] }, deps(feedFetch(), { now: () => NOW, pieceRunners: { value_chain: async () => null } }));
    expect(out.status).toBe("succeeded");
    const run = (await db.query<{ lookback_from: string; pieces: string[] }>("select lookback_from, pieces from agent_runs where slot_key = 'm:feed'")).rows[0];
    expect(run.pieces).toEqual(["feed"]);
    expect(new Date(run.lookback_from).getTime()).toBeLessThan(NOW.getTime() - 7 * 86_400_000); // historical window, not "since the value chain run"
    expect(Number((await db.query<{ n: number }>("select count(*)::int as n from market_signals")).rows[0].n)).toBe(1);
  });

  it("records a failing piece without stopping the others", async () => {
    const db = await setup();
    const ran: string[] = [];
    const out = await runPipeline(db, { kind: "manual", trigger: "manual", slotKey: "m:both", pieces: ["value_chain", "market_sizing"] }, deps(feedFetch(), {
      now: () => NOW,
      pieceRunners: {
        value_chain: async () => { throw new Error("model output failed validation"); },
        market_sizing: async () => { ran.push("market_sizing"); },
      },
    }));
    expect(out.status).toBe("partial");
    expect(ran).toEqual(["market_sizing"]);
    const errors = (await db.query<{ agent: string; message: string }>("select agent, message from agent_errors")).rows;
    expect(errors).toEqual([{ agent: "value_chain", message: "STM value chain failed" }]);
  });

  it("records a run as skipped when no selected piece has code yet", async () => {
    const db = await setup();
    const out = await runPipeline(db, { kind: "manual", trigger: "manual", slotKey: "m:ms", pieces: ["market_sizing"] }, deps(feedFetch(), { now: () => NOW, pieceRunners: {} }));
    expect(out.status).toBe("skipped");
    const run = await runRow(db, out.runId ?? "");
    expect(run.status).toBe("skipped");
    expect(run.stats.stagesSkipped).toContain("Market sizing sources (not built yet)");
  });

  it("a scheduled piece-only run before any feed run is not recorded as the initial scan", async () => {
    const db = await setup();
    const out = await runPipeline(db, { kind: "morning", trigger: "schedule", slotKey: "s:vc", pieces: ["value_chain"] }, deps(feedFetch(), { now: () => NOW, pieceRunners: { value_chain: async () => null } }));
    expect(out.status).toBe("succeeded");
    expect((await db.query<{ kind: string }>("select kind from agent_runs where slot_key = 's:vc'")).rows[0].kind).toBe("morning");
  });

  it("without a selection runs the feed and every piece that has code", async () => {
    const db = await setup();
    const ran: string[] = [];
    const out = await runPipeline(db, { kind: "manual", trigger: "cli", slotKey: "m:all" }, deps(feedFetch(), { now: () => NOW, pieceRunners: { market_sizing: async () => { ran.push("market_sizing"); } } }));
    expect(out.status).toBe("succeeded");
    expect(ran).toEqual(["market_sizing"]);
    expect((await runRow(db, out.status === "skipped" ? "" : out.runId)).pieces).toEqual(["feed", "market_sizing"]);
    expect(Number((await db.query<{ n: number }>("select count(*)::int as n from market_signals")).rows[0].n)).toBe(1);
  });
});
