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
import { availablePieces, PIECE_RUNNERS, type PieceRunner } from "./piece-runners";
import { pieceLabel, RUN_PIECE_IDS, type RunPieceId } from "./pieces";
import { meteredSearch, monthToDateSpend, round6, RunMonitor, runnerInfo } from "./live";

export interface RunDeps {
  fetch?: FetchFn;
  provider?: AiProvider | null;
  embedder?: Embedder;
  search?: SearchProvider | null;
  verifyImages?: boolean;
  now?: () => Date;
  /** Telegram delivery overrides; null turns delivery off (tests). */
  telegram?: NotifyDeps | null;
  /** Liveness heartbeat interval; 0 turns the timer off (tests). Default 20 s. */
  heartbeatMs?: number;
  env?: NodeJS.ProcessEnv;
  /** Code for pieces other than the feed (tests). Default: PIECE_RUNNERS. */
  pieceRunners?: Partial<Record<string, PieceRunner>>;
}

export interface RunRequest {
  kind: RunKind;
  trigger: "schedule" | "manual" | "cron" | "cli";
  slotKey: string;
  scheduledFor?: Date;
  triggeredBy?: string | null;
  /** Which pieces to run (Run now toggles). Default: every piece. A piece with no code yet is skipped and noted. */
  pieces?: RunPieceId[];
}

export type RunOutcome =
  | { status: "skipped"; reason: string; runId?: string }
  | { status: "succeeded" | "partial" | "failed"; runId: string; error?: string };

const LOCK_KEY = "pipeline_lock";
/** Share of the per-run AI budget kept for synthesis (analyst, opportunity explorer, critic). */
export const SYNTHESIS_RESERVE = 0.25;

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
  const runners = deps.pieceRunners ?? PIECE_RUNNERS;
  // Default (schedule, cron, CLI): every piece that has code. Run now passes the pieces the administrator picked.
  const pieces: RunPieceId[] = req.pieces ? RUN_PIECE_IDS.filter((id) => req.pieces!.includes(id)) : availablePieces(runners);
  const runFeed = pieces.includes("feed");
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
    const kind: RunKind = runFeed && !last && req.kind !== "manual" ? "initial" : req.kind;

    const where = runnerInfo(deps.env ?? process.env);
    // A run without the feed records no lookback window, so the next feed run still starts where the last feed run ended.
    await db.query(
      `update agent_runs set status = 'running', kind = $2, started_at = now(), heartbeat_at = now(), lookback_from = $3, lookback_to = $4,
              runner = $5, runner_url = $6, current_stage = 'starting', progress = '{}', est_tokens = 0, est_cost_usd = 0, search_calls = 0, search_cost_usd = 0,
              pieces = $7
        where id = $1`,
      [runId, kind, runFeed ? lookbackFrom.toISOString() : null, runFeed ? now.toISOString() : null, where.runner, where.url, pieces],
    );

    // Monthly budget (AI and search together): the AI cap for this run is whatever is left of it.
    const stats = emptyStats();
    const monthly = settings.billing.monthlyBudgetUsd;
    const spentThisMonth = monthly > 0 ? await monthToDateSpend(db, settings.schedule.timezone, runId) : 0;
    const aiCap = monthly > 0 ? Math.max(0, Math.min(settings.limits.maxCostUsdPerRun, monthly - spentThisMonth)) : settings.limits.maxCostUsdPerRun;
    if (monthly > 0 && aiCap < settings.limits.maxCostUsdPerRun) {
      stats.stagesSkipped.push(aiCap <= 0 ? `AI interpretation (monthly budget of $${monthly} reached)` : `AI budget reduced to $${aiCap.toFixed(2)} (monthly budget)`);
    }

    const resolved = resolveAi(settings.ai);
    const provider = deps.provider !== undefined ? deps.provider : resolved.provider;
    const ai = new AiGateway(provider, settings.ai, { ...settings.limits, maxCostUsdPerRun: aiCap });
    const monitor = new RunMonitor(db, runId, ai, stats);
    ai.onUsage = (r) => monitor.recordAi(r, provider?.name ?? "none");
    const rawSearch = deps.search !== undefined ? deps.search : resolveSearch(settings.search.provider).search;
    const searchPrice = rawSearch ? (settings.billing.searchPriceUsd as Record<string, number>)[rawSearch.name] ?? 0 : 0;
    const search = rawSearch ? meteredSearch(rawSearch, searchPrice, monitor) : null;
    const started = Date.now();
    const deadline = started + settings.schedule.runTimeoutMinutes * 60_000;
    const rid = runId;

    const ctx: RunContext = {
      db, runId: rid, kind, now, lookbackFrom, settings, ai,
      embedder: deps.embedder ?? resolved.embedder,
      fetch: deps.fetch ?? createFetcher(settings.limits.perHostDelayMs),
      search, stats, deadline, verifyImages: deps.verifyImages ?? true,
      heartbeat: async () => {
        await monitor.flush();
        await acquireLock(db, holder, settings.schedule.runTimeoutMinutes + 5);
      },
      log: (level, stage, message, data) => monitor.log(level, stage, message, data),
      progress: (stage, label, done, total) => monitor.setProgress(stage, label, done, total),
      timeLeft: () => Date.now() < deadline,
      error: async (agent, message, detail, sourceId) => {
        await monitor.log("error", agent, message);
        await db.query("insert into agent_errors(run_id, agent, source_id, message, detail) values ($1,$2,$3,$4,$5)", [rid, agent, sourceId ?? null, message.slice(0, 500), detail == null ? null : String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 4000)]);
      },
      step: async (agent, step, fn, meta) => {
        const t0 = new Date();
        const tokens0 = ai.totalTokens, cost0 = ai.costUsd;
        monitor.enterStep(agent, step);
        try {
          const out = await fn();
          await db.query("insert into agent_steps(run_id, agent, step, status, subject_id, input, output, tokens, cost_usd, started_at, finished_at) values ($1,$2,$3,'ok',$4,$5,$6,$7,$8,$9, now())", [
            rid, agent, step, meta?.subjectId ?? null, meta?.input ? JSON.stringify(meta.input) : null, JSON.stringify(summariseOutput(out)), ai.totalTokens - tokens0, ai.costUsd - cost0, t0.toISOString(),
          ]);
          return out;
        } catch (e) {
          await db.query("insert into agent_steps(run_id, agent, step, status, subject_id, output, started_at, finished_at) values ($1,$2,$3,'error',$4,$5,$6, now())", [rid, agent, step, meta?.subjectId ?? null, JSON.stringify({ error: (e as Error).message }), t0.toISOString()]);
          throw e;
        } finally {
          monitor.exitStep();
        }
      },
    };
    if (!ai.available) stats.stagesSkipped.push(`AI interpretation (missing: ${resolved.status.missing.join(", ") || "provider disabled"})`);

    const heartbeatMs = deps.heartbeatMs ?? 20_000;
    monitor.start(heartbeatMs, ctx.heartbeat);
    await ctx.log("info", "run", `Run started (${kind}) on ${where.runner}: ${pieces.map(pieceLabel).join(", ")}`, {
      pieces,
      window: runFeed ? { from: lookbackFrom.toISOString(), to: now.toISOString() } : null,
      aiCostLimitUsd: aiCap,
      ai: ai.available ? settings.ai.models : null,
      search: rawSearch ? { provider: rawSearch.name, pricePerCallUsd: searchPrice } : null,
      runnerUrl: where.url,
    });
    for (const skipped of stats.stagesSkipped) await ctx.log("warn", "run", `Skipped: ${skipped}`);

    let failed = false;
    let fatal: string | undefined;
    const touched: string[] = [];
    let piecesRun = runFeed ? 1 : 0;
    try {
      if (runFeed) {
        const orgs: OrgRef[] = (await db.query<{ name: string; aliases: string[]; strategic_importance: number; on_watchlist: boolean }>("select name, aliases, strategic_importance, on_watchlist from organisations")).rows.map((o) => ({ name: o.name, aliases: o.aliases, strategicImportance: o.strategic_importance, onWatchlist: o.on_watchlist }));
        const keywords = (await db.query<{ value: string }>("select value from watchlists where active and kind in ('keyword','technology')")).rows.map((r) => r.value);

        // Hold back part of the AI budget for synthesis while items are processed.
        ai.reserveShare = SYNTHESIS_RESERVE;

        // Agent 1: Scout
        ctx.progress("scout", "Collecting sources");
        await ctx.log("info", "scout", "Collecting sources");
        const items = await runScout(ctx);
        await ctx.log("info", "scout", `Found ${items.length} new items to process`, { sourcesAccessed: stats.sourcesAccessed, sourcesFailed: stats.sourcesFailed, searchCalls: stats.searchCalls, duplicates: stats.duplicateArticles });
        ctx.progress("process", "Processing items", 0, items.length);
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
          ctx.progress("process", "Processing items", ++i, items.length);
          if (i % 10 === 0 || i === items.length) {
            await ctx.heartbeat();
            await ctx.log("info", "process", `Processed ${i} of ${items.length} items`, { newEvents: stats.newEvents, materialUpdates: stats.materialUpdates, filtered: stats.articlesFiltered, costUsd: round6(ai.costUsd) });
          }
        }

        if (ai.denied > 0) {
          const note = `AI curation stopped for some items to keep ${Math.round(SYNTHESIS_RESERVE * 100)}% of the AI budget for the briefing (${ai.totalTokens.toLocaleString("en-GB")} tokens used); those items were classified without AI`;
          stats.stagesSkipped.push(note);
          await ctx.log("warn", "process", note);
        }

        ctx.progress("research", "Deep research", 0, touched.length);
        await ctx.log("info", "researcher", `Deep research on up to ${Math.min(touched.length, settings.limits.maxDeepResearchPerRun)} signals`);

        await runDeepResearch(ctx, touched).catch(async (e) => { failed = true; await ctx.error("researcher", "Deep research stage failed", (e as Error).message); });
        ctx.progress("themes", "Updating themes");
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
          ai.reserveShare = 0;
          ctx.progress("synthesis", "Writing the briefing");
          await ctx.log("info", "analyst", "Synthesis: insights, themes, opportunities and threats");
          await ctx.heartbeat();
          const syn = await runSynthesis(ctx, b.rows[0].id).catch(async (e) => {
            failed = true;
            await ctx.error("analyst", "Synthesis stage failed", (e as Error).message);
            return null;
          });
          await db.query("update briefings set significant_insights = $2, status = case when $3 then 'partial' else status end where id = $1", [b.rows[0].id, syn?.insightIds.length ?? 0, failed && ai.available]);
        }

        // Agent 8: Evaluator. Records findings; failures never fail the run's intelligence.
        if (settings.evaluation?.enabled) {
          ctx.progress("evaluation", "Evaluating output");
          await ctx.log("info", "evaluator", "Evaluating the briefing and feed");
          await runEvaluation(ctx, { briefingId: b.rows[0].id }).catch(async (e) => { await ctx.error("evaluator", "Evaluation failed", (e as Error).message); });
        }
      }

      // Other pieces, in a fixed order. Each one's failure is recorded and does not stop the others.
      ai.reserveShare = 0;
      for (const piece of pieces) {
        if (piece === "feed") continue;
        const run = runners[piece];
        if (!run) {
          const note = `${pieceLabel(piece)} (not built yet)`;
          stats.stagesSkipped.push(note);
          await ctx.log("warn", "run", `Skipped: ${note}`);
          continue;
        }
        if (!ctx.timeLeft()) {
          stats.stagesSkipped.push(`${pieceLabel(piece)} (run timeout)`);
          failed = true;
          continue;
        }
        ctx.progress(piece, pieceLabel(piece));
        await ctx.log("info", piece, `Running ${pieceLabel(piece)}`);
        await ctx.heartbeat();
        piecesRun++;
        await ctx.step(piece, "run", () => run(ctx)).catch(async (e) => {
          failed = true;
          await ctx.error(piece, `${pieceLabel(piece)} failed`, (e as Error).message);
        });
      }
    } catch (e) {
      fatal = (e as Error).message;
      failed = true;
      await ctx.log("error", "run", `Run stopped: ${fatal}`);
    } finally {
      monitor.stop();
    }

    stats.aiCalls = ai.calls;
    stats.aiTokens = ai.totalTokens;
    stats.aiCostUsd = Math.round(ai.costUsd * 10000) / 10000;
    stats.durationMs = Date.now() - started;
    const errorCount = Number((await db.query<{ n: number }>("select count(*)::int as n from agent_errors where run_id = $1", [rid])).rows[0].n);
    // Nothing ran (every selected piece has no code yet): record the run as skipped, not as a success.
    const finalStatus = fatal ? "failed" : failed || errorCount > 0 ? "partial" : piecesRun === 0 ? "skipped" : "succeeded";
    monitor.setProgress("done", finalStatus === "succeeded" ? "Finished" : finalStatus === "skipped" ? "Nothing to run" : finalStatus === "partial" ? "Finished with problems" : "Failed");
    await monitor.flush().catch(() => undefined);
    await db.query("update agent_runs set status = $2, finished_at = now(), heartbeat_at = now(), stats = $3, est_tokens = $4, est_cost_usd = $5, error = $6 where id = $1", [
      rid, finalStatus, JSON.stringify(stats), ai.totalTokens, round6(ai.costUsd), fatal ?? null,
    ]);
    await ctx.log(finalStatus === "failed" ? "error" : finalStatus === "partial" ? "warn" : "info", "run", `Run ${finalStatus} in ${Math.round(stats.durationMs / 1000)}s`, {
      errors: errorCount, aiCalls: ai.calls, aiTokens: ai.totalTokens, aiCostUsd: round6(ai.costUsd), searchCalls: monitor.searchCalls, searchCostUsd: round6(monitor.searchCostUsd),
    });
    // Telegram highlights after a run that produced a briefing. Never affects the run's status.
    if (runFeed && finalStatus !== "failed" && deps.telegram !== null) await notifyRunHighlights(db, rid, deps.telegram ?? {});
    if (finalStatus === "skipped") return { status: "skipped", reason: `nothing to run: ${stats.stagesSkipped.join("; ")}`, runId: rid };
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
