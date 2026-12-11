import { describe, expect, it } from "vitest";
import { addFeed, deps, fakeFetch, fakeProvider, longText, rss, testDb } from "./helpers";
import { runPipeline } from "@/lib/pipeline/runner";
import { setSetting } from "@/lib/repo/settings";
import { DEFAULT_SETTINGS } from "@/lib/config/defaults";
import { AiGateway, estimateCost } from "@/lib/ai/gateway";
import { withUsage, type AiProvider } from "@/lib/ai/types";
import { billingOverview, liveRun, runUsage } from "@/lib/admin/billing";
import { runnerInfo } from "@/lib/pipeline/live";
import type { SearchProvider } from "@/lib/search/providers";
import { z } from "zod";

const NOW = new Date("2026-12-11T02:00:00Z");
const day = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toUTCString();

const handlers = {
  curator: () => ({
    relevant: true, curated_headline: null, factual_summary: "Elsevier launched an AI peer review assistant.", event_date: null, category: "product", content_type: "product",
    organisations: ["Elsevier"], themes: ["ai_evaluation"], technologies: [], value_chain_stages: ["peer_review"], tnq_products: [],
    is_adjacent_industry: false, regulatory_status: "not_regulatory", scores: { strategic_relevance: 4, business_impact: 4, urgency: 2 },
    what_changed: "Peer review assistance moved into the editor workflow.", why_it_matters: "Editorial services may be bundled.", potential_implications: "Pressure on screening services.",
    think_further: [],
  }),
  research: () => ({ claims: [], primary_source_found: false, contradictions: [], notes: null }),
  analyst: () => ({ executive_summary: [], insights: [], themes: [], threats: [], investigations: [], pm_questions: [] }),
  explorer: () => ({ opportunities: [] }),
};

function fakeSearch(): SearchProvider & { calls: number } {
  const s = {
    name: "tavily",
    calls: 0,
    async search() {
      s.calls++;
      return [];
    },
  };
  return s;
}

async function setup() {
  const db = await testDb();
  await setSetting(db, "ai", { ...DEFAULT_SETTINGS.ai, provider: "anthropic" });
  await setSetting(db, "search", { provider: "tavily", queriesPerOrganisation: 1 });
  await setSetting(db, "evaluation", { ...DEFAULT_SETTINGS.evaluation, enabled: false });
  await addFeed(db, "Feed", "https://f.example.org/feed");
  const fetch = fakeFetch({ "https://f.example.org/feed": { contentType: "application/rss+xml", body: rss([{ title: "Elsevier launches AI peer review assistant", link: "https://f.example.org/a", description: longText("Elsevier launched an AI assistant for peer review."), pubDate: day(1) }]) } });
  return { db, fetch };
}

describe("run billing", () => {
  it("records each AI call with provider-reported tokens and each search call with its configured price", async () => {
    const { db, fetch } = await setup();
    const search = fakeSearch();
    const r = await runPipeline(db, { kind: "manual", trigger: "cli", slotKey: "m" }, { ...deps(fetch), provider: fakeProvider(handlers), search, now: () => NOW });
    expect(r.status).not.toBe("failed");

    const usage = (await db.query<{ kind: string; model: string | null; task: string | null; agent: string | null; input_tokens: number; output_tokens: number; cost_usd: string }>(
      "select kind, model, task, agent, input_tokens, output_tokens, cost_usd from agent_usage order by created_at")).rows;
    const ai = usage.filter((u) => u.kind === "ai");
    const searches = usage.filter((u) => u.kind === "search");
    expect(ai.length).toBeGreaterThan(0);
    expect(ai.every((u) => u.input_tokens === 100 && u.output_tokens === 50)).toBe(true);
    // Priced by the model the gateway routed to, not the provider's echo.
    const curator = ai.find((u) => u.agent === "curator");
    expect(curator?.model).toBe(DEFAULT_SETTINGS.ai.models.classification);
    expect(Number(curator?.cost_usd)).toBeCloseTo(estimateCost(DEFAULT_SETTINGS.ai.models.classification, 100, 50), 6);
    expect(searches).toHaveLength(search.calls);
    expect(search.calls).toBeGreaterThan(0);
    expect(searches.every((s) => Number(s.cost_usd) === DEFAULT_SETTINGS.billing.searchPriceUsd.tavily)).toBe(true);

    const run = (await db.query<{ est_cost_usd: string; search_calls: number; search_cost_usd: string; current_stage: string }>("select est_cost_usd, search_calls, search_cost_usd, current_stage from agent_runs")).rows[0];
    const aiTotal = ai.reduce((s, u) => s + Number(u.cost_usd), 0);
    expect(Number(run.est_cost_usd)).toBeCloseTo(aiTotal, 5);
    expect(run.search_calls).toBe(search.calls);
    expect(Number(run.search_cost_usd)).toBeCloseTo(search.calls * DEFAULT_SETTINGS.billing.searchPriceUsd.tavily, 6);
    expect(run.current_stage).toBe("done");

    const overview = await billingOverview(db);
    expect(overview.runs).toHaveLength(1);
    expect(overview.runs[0].total_cost).toBeCloseTo(aiTotal + search.calls * 0.008, 5);
    expect(overview.daily.reduce((s, d) => s + d.runs, 0)).toBe(1);

    const breakdown = await runUsage(db, r.status === "skipped" ? "" : r.runId);
    expect(breakdown.recorded).toBe(true);
    expect(breakdown.byTask.map((t) => t.key)).toContain("classification");
    expect(breakdown.search[0]).toMatchObject({ provider: "tavily", calls: search.calls });
  });

  it("writes a live progress log that can be read incrementally", async () => {
    const { db, fetch } = await setup();
    const r = await runPipeline(db, { kind: "manual", trigger: "cli", slotKey: "m" }, { ...deps(fetch), provider: fakeProvider(handlers), now: () => NOW });
    const live = await liveRun(db);
    expect(live.run?.id).toBe(r.runId);
    expect(live.run?.active).toBe(false);
    const messages = live.events.map((e) => e.message);
    expect(messages[0]).toMatch(/^Run started/);
    expect(messages.some((m) => /Processed 1 of 1 items/.test(m))).toBe(true);
    expect(messages.at(-1)).toMatch(/^Run (succeeded|partial)/);
    const next = await liveRun(db, { runId: r.status === "skipped" ? null : r.runId, after: live.cursor });
    expect(next.events).toHaveLength(0);
  });

  it("logs errors to the live log and flags a running run with no heartbeat as stale", async () => {
    const db = await testDb();
    await addFeed(db, "Broken", "https://f.example.org/broken");
    const r = await runPipeline(db, { kind: "manual", trigger: "cli", slotKey: "m" }, { ...deps(fakeFetch({ "https://f.example.org/broken": { status: 500 } })), now: () => NOW });
    const live = await liveRun(db, { runId: r.status === "skipped" ? null : r.runId });
    expect(live.events.some((e) => e.level === "error" && /Source failed: Broken/.test(e.message))).toBe(true);

    await db.query("insert into agent_runs(slot_key, kind, trigger, status, started_at, heartbeat_at) values ('x','manual','manual','running', now() - interval '20 minutes', now() - interval '10 minutes')");
    const stuck = await liveRun(db);
    expect(stuck.run?.active).toBe(true);
    expect(stuck.run?.stale).toBe(true);
  });

  it("stops AI stages when the monthly budget is used up", async () => {
    const { db, fetch } = await setup();
    await setSetting(db, "billing", { ...DEFAULT_SETTINGS.billing, monthlyBudgetUsd: 1 });
    await db.query("insert into agent_runs(slot_key, kind, trigger, status, started_at, finished_at, est_cost_usd) values ('earlier','manual','manual','succeeded', now(), now(), 1.5)");
    const provider = fakeProvider(handlers);
    await runPipeline(db, { kind: "manual", trigger: "cli", slotKey: "m" }, { ...deps(fetch), provider, now: () => NOW });
    expect(provider.calls).toHaveLength(0);
    const stats = (await db.query<{ stats: { stagesSkipped: string[] } }>("select stats from agent_runs where slot_key = 'm'")).rows[0].stats;
    expect(stats.stagesSkipped.join(" ")).toMatch(/monthly budget/);
  });
});

describe("AI gateway accounting", () => {
  const cfg = { ...DEFAULT_SETTINGS.ai };
  const limits = { maxTokensPerRun: 1_000_000, maxCostUsdPerRun: 10 };
  const req = { task: "synthesis" as const, system: "s", user: "u", schema: z.object({ ok: z.boolean() }), label: "x" };

  it("counts cache tokens and records calls that fail after being billed", async () => {
    const provider: AiProvider = {
      name: "fake",
      async generate() {
        throw withUsage(new Error("Output truncated"), { inputTokens: 1000, outputTokens: 8000, cacheReadTokens: 500 });
      },
    };
    const ai = new AiGateway(provider, cfg, limits);
    const seen: { ok: boolean; costUsd: number }[] = [];
    ai.onUsage = (r) => void seen.push({ ok: r.ok, costUsd: r.costUsd });
    await expect(ai.run(req)).rejects.toThrow("Output truncated");
    expect(seen).toHaveLength(1);
    expect(seen[0].ok).toBe(false);
    // claude-opus-5-5: $4 in, $20 out, $0.20 cache read per million.
    expect(seen[0].costUsd).toBeCloseTo((1000 * 4 + 8000 * 20 + 500 * 0.2) / 1_000_000, 9);
    expect(ai.totalTokens).toBe(9500);
  });

  it("holds back part of the budget for synthesis while items are processed", async () => {
    const provider: AiProvider = { name: "fake", async generate() { return { data: { ok: true } as never, model: "m", usage: { inputTokens: 700, outputTokens: 0 } }; } };
    const ai = new AiGateway(provider, cfg, { maxTokensPerRun: 10_000, maxCostUsdPerRun: 10 });
    ai.reserveShare = 0.25;
    let n = 0;
    while (ai.canSpend()) {
      await ai.run({ ...req, task: "classification" });
      n++;
    }
    expect(ai.totalTokens + 4000).toBeGreaterThan(7500); // stopped at 75% of the token budget
    expect(ai.denied).toBe(1);
    ai.reserveShare = 0;
    expect(ai.canSpend()).toBe(true); // the reserve is available to synthesis
    expect(n).toBe(6);
  });

  it("names the GitHub Actions run when running on Actions", () => {
    expect(runnerInfo({ GITHUB_ACTIONS: "true", GITHUB_RUN_ID: "42", GITHUB_REPOSITORY: "o/r", GITHUB_SERVER_URL: "https://github.com" } as unknown as NodeJS.ProcessEnv))
      .toEqual({ runner: "github", url: "https://github.com/o/r/actions/runs/42" });
    expect(runnerInfo({} as NodeJS.ProcessEnv).url).toBeNull();
  });
});

describe("hard cost limit", () => {
  it("refuses a call whose worst case would take the run over the cost limit", async () => {
    let calls = 0;
    const provider: AiProvider = { name: "fake", async generate() { calls++; return { data: { ok: true } as never, model: "m", usage: { inputTokens: 1000, outputTokens: 1000 } }; } };
    // claude-opus-5-5 at 12,000 output tokens: up to $0.24 per call.
    const ai = new AiGateway(provider, { ...DEFAULT_SETTINGS.ai }, { maxTokensPerRun: 2_000_000, maxCostUsdPerRun: 0.5 });
    const req = { task: "synthesis" as const, system: "s", user: "u", schema: z.object({ ok: z.boolean() }), label: "analyst", maxTokens: 12_000 };
    ai.costUsd = 0.3;
    await expect(ai.run(req)).rejects.toThrow(/cost limit/);
    expect(calls).toBe(0);
    ai.costUsd = 0.2;
    await ai.run(req);
    expect(calls).toBe(1);
    expect(ai.costUsd).toBeLessThanOrEqual(0.5);
  });
});
