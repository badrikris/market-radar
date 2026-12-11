import type { Db } from "@/lib/db/types";
import { getAllSettings } from "@/lib/repo/settings";
import { AiGateway, resolveAi } from "@/lib/ai/gateway";
import type { AiProvider, Embedder } from "@/lib/ai/types";
import { createFetcher, type FetchFn } from "@/lib/ingest/fetcher";
import { resolveSearch, type SearchProvider } from "@/lib/search/providers";
import type { OrgRef } from "@/lib/intel/classify";
import { emptyStats, type RunContext, type RunKind } from "./context";
import { runScout } from "./agents/scout";
import { processItem } from "./agents/process";
import { runDeepResearch } from "./agents/researcher";
import { runSynthesis, updateThemesHeuristic } from "./agents/synthesis";
import { runEvaluation } from "@/lib/eval/evaluator";
import { notifyRunHighlights, type NotifyDeps } from "@/lib/notify/telegram";

export interface RunDeps {
  fetch?: FetchFn;
  provider?: AiProvider | null;
  embedder?: Embedder;
  search?: SearchProvider | null;
  verifyImages?: boolean;
  now?: () => Date;
  /** Telegram delivery overrides; null turns delivery off (tests). */
  telegram?: NotifyDeps | null;
}

export interface RunRequest {
  kind: RunKind;
  trigger: "schedule" | "manual" | "cron" | "cli";
  slotKey: string;
  scheduledFor?: Date;
  triggeredBy?: string | null;
}

export type RunOutcome =
  | { status: "skipped"; reason: string; runId?: string }
  | { status: "succeeded" | "partial" | "failed"; runId: string; error?: string };

const LOCK_KEY = "pipeline_lock";

/** Lease-based lock stored in Postgres (works across processes and connection pools). */
export async function acquireLock(db: Db, holder: string, leaseMinutes: number): Promise<boolean> {
  const until = new Date(Date.now() + leaseMinutes * 60_000).toISOString();
  const r = await db.query(
    `insert into app_settings(key, value) values ($1, $2)
     on conflict (key) do update set value = excluded.value, updated_at = now()
       where (app_settings.value->>'until')::timestamptz < now() or app_settings.value->>'holder' = $3
     returning key`,
    [LOCK_KEY, JSON.stringify({ holder, until }), holder],
  );
  return r.rows.length > 0;
}

export async function releaseLock(db: Db, holder: string) {
  await db.query(`delete from app_settings where key = $1 and value->>'holder' = $2`, [LOCK_KEY, holder]);
}

/**
 * Claims a run slot idempotently. A slot that already succeeded is never re-run; a failed slot is
 * retried up to maxAttempts; a "running" slot with a stale heartbeat is treated as crashed.
 */
async function claimSlot(db: Db, req: RunRequest, maxAttempts: number, staleMinutes: number): Promise<{ runId: string } | { skip: string; runId?: string }> {
  const ins = await db.query<{ id: string }>(
    `insert into agent_runs(slot_key, kind, trigger, status, scheduled_for, triggered_by) values ($1,$2,$3,'queued',$4,$5)
     on conflict (slot_key) do nothing returning id`,
    [req.slotKey, req.kind, req.trigger, req.scheduledFor?.toISOString() ?? null, req.triggeredBy ?? null],
  );
  if (ins.rows[0]) return { runId: ins.rows[0].id };
  const ex = (await db.query<{ id: string; status: string; attempt: number; heartbeat_at: string | null }>("select id, status, attempt, heartbeat_at from agent_runs where slot_key = $1", [req.slotKey])).rows[0];
  if (ex.status === "succeeded" || ex.status === "partial" || ex.status === "skipped") return { skip: `slot ${req.slotKey} already ${ex.status}`, runId: ex.id };
  if (ex.status === "running" || ex.status === "queued") {
    const fresh = ex.heartbeat_at && Date.now() - new Date(ex.heartbeat_at).getTime() < staleMinutes * 60_000;
    if (fresh) return { skip: `slot ${req.slotKey} is running`, runId: ex.id };
    await db.query("update agent_runs set status = 'failed', error = coalesce(error, 'Stale run: no heartbeat (process crashed or timed out)'), finished_at = now() where id = $1", [ex.id]);
  }
  if (ex.attempt >= maxAttempts) return { skip: `slot ${req.slotKey} failed ${ex.attempt} times; giving up`, runId: ex.id };
  await db.query("update agent_runs set status = 'queued', attempt = attempt + 1, error = null, trigger = $2 where id = $1", [ex.id, req.trigger]);
  return { runId: ex.id };
}

export async function runPipeline(db: Db, req: RunRequest, deps: RunDeps = {}): Promise<RunOutcome> {
  const settings = await getAllSettings(db);
  const now = deps.now?.() ?? new Date();
  const holder = `${req.slotKey}:${process.pid}:${Math.random().toString(36).slice(2, 8)}`;
  if (!(await acquireLock(db, holder, settings.schedule.runTimeoutMinutes + 5))) return { status: "skipped", reason: "another run holds the pipeline lock" };
  let runId: string | undefined;
  try {
    const claim = await claimSlot(db, req, settings.schedule.maxAttempts, Math.min(15, settings.schedule.runTimeoutMinutes));
    if ("skip" in claim) return { status: "skipped", reason: claim.skip, runId: claim.runId };
    runId = claim.runId;

    // Incremental window: since the previous successful run (or the historical scan window).
    const last = (await db.query<{ lookback_to: string }>("select lookback_to from agent_runs where status in ('succeeded','partial') and lookback_to is not null order by lookback_to desc limit 1")).rows[0];
    const lookbackFrom = req.kind === "initial" || !last
      ? new Date(now.getTime() - settings.schedule.initialLookbackDays * 86_400_000)
      : new Date(Math.min(new Date(last.lookback_to).getTime(), now.getTime() - 3 * 3600_000));
    const kind: RunKind = !last && req.kind !== "manual" ? "initial" : req.kind;

    await db.query("update agent_runs set status = 'running', kind = $2, started_at = now(), heartbeat_at = now(), lookback_from = $3, lookback_to = $4 where id = $1", [runId, kind, lookbackFrom.toISOString(), now.toISOString()]);

    const resolved = resolveAi(settings.ai);
    const provider = deps.provider !== undefined ? deps.provider : resolved.provider;
    const ai = new AiGateway(provider, settings.ai, settings.limits);
    const search = deps.search !== undefined ? deps.search : resolveSearch(settings.search.provider).search;
    const stats = emptyStats();
    const started = Date.now();
    const deadline = started + settings.schedule.runTimeoutMinutes * 60_000;
    const rid = runId;

    const ctx: RunContext = {
      db, runId: rid, kind, now, lookbackFrom, settings, ai,
      embedder: deps.embedder ?? resolved.embedder,
      fetch: deps.fetch ?? createFetcher(settings.limits.perHostDelayMs),
      search, stats, deadline, verifyImages: deps.verifyImages ?? true,
      heartbeat: async () => {
        await db.query("update agent_runs set heartbeat_at = now(), stats = $2 where id = $1", [rid, JSON.stringify(stats)]);
        await acquireLock(db, holder, settings.schedule.runTimeoutMinutes + 5);
      },
      timeLeft: () => Date.now() < deadline,
      error: async (agent, message, detail, sourceId) => {
        await db.query("insert into agent_errors(run_id, agent, source_id, message, detail) values ($1,$2,$3,$4,$5)", [rid, agent, sourceId ?? null, message.slice(0, 500), detail == null ? null : String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 4000)]);
      },
      step: async (agent, step, fn, meta) => {
        const t0 = new Date();
        const tokens0 = ai.totalTokens, cost0 = ai.costUsd;
        try {
          const out = await fn();
          await db.query("insert into agent_steps(run_id, agent, step, status, subject_id, input, output, tokens, cost_usd, started_at, finished_at) values ($1,$2,$3,'ok',$4,$5,$6,$7,$8,$9, now())", [
            rid, agent, step, meta?.subjectId ?? null, meta?.input ? JSON.stringify(meta.input) : null, JSON.stringify(summariseOutput(out)), ai.totalTokens - tokens0, ai.costUsd - cost0, t0.toISOString(),
          ]);
          return out;
        } catch (e) {
          await db.query("insert into agent_steps(run_id, agent, step, status, subject_id, output, started_at, finished_at) values ($1,$2,$3,'error',$4,$5,$6, now())", [rid, agent, step, meta?.subjectId ?? null, JSON.stringify({ error: (e as Error).message }), t0.toISOString()]);
          throw e;
        }
      },
    };
    if (!ai.available) stats.stagesSkipped.push(`AI interpretation (missing: ${resolved.status.missing.join(", ") || "provider disabled"})`);

    let failed = false;
    let fatal: string | undefined;
    const touched: string[] = [];
    try {
      const orgs: OrgRef[] = (await db.query<{ name: string; aliases: string[]; strategic_importance: number; on_watchlist: boolean }>("select name, aliases, strategic_importance, on_watchlist from organisations")).rows.map((o) => ({ name: o.name, aliases: o.aliases, strategicImportance: o.strategic_importance, onWatchlist: o.on_watchlist }));
      const keywords = (await db.query<{ value: string }>("select value from watchlists where active and kind in ('keyword','technology')")).rows.map((r) => r.value);

      // Agent 1: Scout
      const items = await runScout(ctx);
      await ctx.heartbeat();

      // Agents 2, 3, 7: per item research, history, curation. Item failures are isolated.
      let i = 0;
      for (const item of items) {
        if (!ctx.timeLeft()) {
          stats.stagesSkipped.push(`processing stopped at item ${i} of ${items.length} (run timeout)`);
          failed = true;
          break;
        }
        try {
          const out = await processItem(ctx, item, orgs, keywords);
          if (out.signalId && (out.status === "new_event" || out.status === "material_update")) touched.push(out.signalId);
        } catch (e) {
          failed = true;
          await ctx.error("pipeline", `Item failed: ${item.url}`, (e as Error).stack ?? (e as Error).message, item.sourceId);
        }
        if (++i % 10 === 0) await ctx.heartbeat();
      }

      await runDeepResearch(ctx, touched).catch(async (e) => { failed = true; await ctx.error("researcher", "Deep research stage failed", (e as Error).message); });
      await updateThemesHeuristic(ctx).catch(async (e) => { failed = true; await ctx.error("analyst", "Theme tracking failed", (e as Error).message); });

      // Briefing shell first, so a synthesis failure still leaves an auditable briefing.
      const istDate = new Intl.DateTimeFormat("en-CA", { timeZone: settings.schedule.timezone }).format(now);
      const briefingKind = kind;
      const sourcesReviewed = stats.sourcesAccessed + stats.searchCalls;
      const status = ai.available ? (stats.newEvents + stats.materialUpdates === 0 ? "no_developments" : "complete") : "ai_not_configured";
      const b = await db.query<{ id: string }>(
        "insert into briefings(run_id, kind, briefing_date, status, sources_reviewed, new_signals, updated_signals, signal_ids) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id",
        [rid, briefingKind, istDate, status, sourcesReviewed, stats.signalsCreated, stats.materialUpdates, touched],
      );
      if (stats.newEvents + stats.materialUpdates > 0 || kind === "initial") {
        const syn = await runSynthesis(ctx, b.rows[0].id).catch(async (e) => {
          failed = true;
          await ctx.error("analyst", "Synthesis stage failed", (e as Error).message);
          return null;
        });
        await db.query("update briefings set significant_insights = $2, status = case when $3 then 'partial' else status end where id = $1", [b.rows[0].id, syn?.insightIds.length ?? 0, failed && ai.available]);
      }

      // Agent 8: Evaluator. Records findings; failures never fail the run's intelligence.
      if (settings.evaluation?.enabled) {
        await runEvaluation(ctx, { briefingId: b.rows[0].id }).catch(async (e) => { await ctx.error("evaluator", "Evaluation failed", (e as Error).message); });
      }
    } catch (e) {
      fatal = (e as Error).message;
      failed = true;
    }

    stats.aiCalls = ai.calls;
    stats.aiTokens = ai.totalTokens;
    stats.aiCostUsd = Math.round(ai.costUsd * 10000) / 10000;
    stats.durationMs = Date.now() - started;
    const errorCount = Number((await db.query<{ n: number }>("select count(*)::int as n from agent_errors where run_id = $1", [rid])).rows[0].n);
    const finalStatus = fatal ? "failed" : failed || errorCount > 0 ? "partial" : "succeeded";
    await db.query("update agent_runs set status = $2, finished_at = now(), heartbeat_at = now(), stats = $3, est_tokens = $4, est_cost_usd = $5, error = $6 where id = $1", [
      rid, finalStatus, JSON.stringify(stats), ai.totalTokens, ai.costUsd, fatal ?? null,
    ]);
    // Telegram highlights after a run that produced a briefing. Never affects the run's status.
    if (finalStatus !== "failed" && deps.telegram !== null) await notifyRunHighlights(db, rid, deps.telegram ?? {});
    return { status: finalStatus, runId: rid, error: fatal };
  } catch (e) {
    if (runId) await db.query("update agent_runs set status = 'failed', finished_at = now(), error = $2 where id = $1", [runId, (e as Error).message]);
    return { status: "failed", runId: runId ?? "", error: (e as Error).message };
  } finally {
    await releaseLock(db, holder);
  }
}

function summariseOutput(out: unknown): unknown {
  if (out && typeof out === "object" && "data" in (out as Record<string, unknown>)) {
    const o = out as { data: unknown; model?: string; usage?: unknown };
    return { model: o.model, usage: o.usage, data: o.data };
  }
  return out ?? null;
}
