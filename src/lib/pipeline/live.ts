import type { Db } from "@/lib/db/types";
import type { AiGateway, AiUsageRecord } from "@/lib/ai/gateway";
import type { SearchProvider } from "@/lib/search/providers";
import type { RunStats } from "./context";

/**
 * Live run monitoring: a progress log (agent_events), metered usage rows (agent_usage) and a liveness heartbeat.
 * Everything here is best effort. A failed write is reported on the console and never fails the run.
 */

export type EventLevel = "info" | "warn" | "error";

export interface RunProgress {
  stage: string;
  label: string;
  done: number;
  total: number;
  /** The agent step running now, e.g. "analyst: synthesis". */
  activity: string | null;
  updatedAt: string;
}

export class RunMonitor {
  progress: RunProgress = { stage: "starting", label: "Starting", done: 0, total: 0, activity: null, updatedAt: new Date().toISOString() };
  searchCalls = 0;
  searchCostUsd = 0;
  private steps: { agent: string; step: string }[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private db: Db,
    readonly runId: string,
    private ai: AiGateway,
    private stats: RunStats,
  ) {}

  async log(level: EventLevel, stage: string, message: string, data?: unknown) {
    try {
      await this.db.query("insert into agent_events(run_id, level, stage, message, data) values ($1,$2,$3,$4,$5)", [
        this.runId, level, stage, message.slice(0, 500), data === undefined ? null : JSON.stringify(data),
      ]);
    } catch (e) {
      console.error("[run] event write failed:", (e as Error).message);
    }
  }

  /** Updates the in-memory progress; the heartbeat writes it to the run row. */
  setProgress(stage: string, label: string, done = 0, total = 0) {
    this.progress = { ...this.progress, stage, label, done, total, updatedAt: new Date().toISOString() };
  }

  enterStep(agent: string, step: string) {
    this.steps.push({ agent, step });
    this.progress = { ...this.progress, activity: `${agent}: ${step}`, updatedAt: new Date().toISOString() };
  }

  exitStep() {
    this.steps.pop();
    const top = this.steps.at(-1);
    this.progress = { ...this.progress, activity: top ? `${top.agent}: ${top.step}` : null };
  }

  private get current() {
    return this.steps.at(-1) ?? null;
  }

  async recordAi(r: AiUsageRecord, provider: string) {
    const cur = this.current;
    try {
      await this.db.query(
        `insert into agent_usage(run_id, kind, provider, model, task, agent, step, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd)
         values ($1,'ai',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [this.runId, provider, r.model, r.task, cur?.agent ?? null, cur?.step ?? r.label, r.usage.inputTokens, r.usage.outputTokens, r.usage.cacheReadTokens ?? 0, r.usage.cacheWriteTokens ?? 0, r.costUsd],
      );
    } catch (e) {
      console.error("[run] usage write failed:", (e as Error).message);
    }
  }

  async recordSearch(provider: string, costUsd: number) {
    this.searchCalls++;
    this.searchCostUsd += costUsd;
    const cur = this.current;
    try {
      await this.db.query("insert into agent_usage(run_id, kind, provider, agent, step, cost_usd) values ($1,'search',$2,$3,$4,$5)", [
        this.runId, provider, cur?.agent ?? null, cur?.step ?? null, costUsd,
      ]);
    } catch (e) {
      console.error("[run] usage write failed:", (e as Error).message);
    }
  }

  /** Writes liveness, progress, stats and cost so far to the run row. */
  async flush() {
    await this.db.query(
      `update agent_runs set heartbeat_at = now(), stats = $2, current_stage = $3, progress = $4, est_tokens = $5, est_cost_usd = $6,
              search_calls = $7, search_cost_usd = $8 where id = $1`,
      [this.runId, JSON.stringify(this.stats), this.progress.stage, JSON.stringify(this.progress), this.ai.totalTokens, round6(this.ai.costUsd), this.searchCalls, round6(this.searchCostUsd)],
    );
  }

  /** Heartbeat on a timer, so a long AI call or slow feed still shows the process is alive. */
  start(intervalMs: number, beat: () => Promise<void>) {
    if (intervalMs <= 0) return;
    this.timer = setInterval(() => {
      beat().catch((e) => console.error("[run] heartbeat failed:", (e as Error).message));
    }, intervalMs);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

export const round6 = (n: number) => Math.round(n * 1_000_000) / 1_000_000;

/** Wraps a search provider so each successful call is recorded with its configured price. */
export function meteredSearch(inner: SearchProvider, pricePerCall: number, monitor: RunMonitor): SearchProvider {
  return {
    name: inner.name,
    async search(query, opts) {
      const results = await inner.search(query, opts);
      await monitor.recordSearch(inner.name, pricePerCall);
      return results;
    },
  };
}

/** Where the run is executing, with a link to the GitHub Actions run when there is one. */
export function runnerInfo(env: NodeJS.ProcessEnv = process.env): { runner: string; url: string | null } {
  if (env.GITHUB_ACTIONS === "true" && env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY) {
    const server = env.GITHUB_SERVER_URL || "https://github.com";
    return { runner: "github", url: `${server}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` };
  }
  if (env.VERCEL) return { runner: "vercel", url: null };
  return { runner: "server", url: null };
}

/** Month-to-date spend (AI and search) in the schedule's time zone, for the monthly budget. */
export async function monthToDateSpend(db: Db, timezone: string, excludeRunId?: string): Promise<number> {
  const r = await db.query<{ total: string | null }>(
    `select coalesce(sum(est_cost_usd + coalesce(search_cost_usd, 0)), 0) as total from agent_runs
      where coalesce(started_at, created_at) >= (date_trunc('month', now() at time zone $1) at time zone $1)
        and ($2::uuid is null or id <> $2::uuid)`,
    [timezone, excludeRunId ?? null],
  );
  return Number(r.rows[0]?.total ?? 0);
}
