import type { Db } from "@/lib/db/types";
import { getAllSettings } from "@/lib/repo/settings";
import { priceTable } from "@/lib/ai/gateway";
import { safeExternalHref } from "@/lib/security/url-safety";
import { ServiceError } from "./service";

/**
 * Billing and live run views for administrators. Costs are estimates: provider-reported token counts × the price table,
 * and search calls × the configured price per call. Runs recorded before usage tracking have no per-model breakdown;
 * their search cost is estimated from the recorded search call count.
 */

/** A run with no heartbeat for this long is shown as possibly stuck. The pipeline beats every 20 s. */
export const STALE_AFTER_SECONDS = 180;

const n = (v: unknown) => Number(v ?? 0);

/** SQL for a run's search cost, falling back to calls × price for runs recorded before usage tracking. */
const SEARCH_COST = "coalesce(r.search_cost_usd, coalesce((r.stats->>'searchCalls')::numeric, 0) * $1::numeric)";

export async function billingOverview(db: Db, opts: { runs?: number } = {}) {
  const settings = await getAllSettings(db);
  const tz = settings.schedule.timezone;
  const legacySearchPrice = (settings.billing.searchPriceUsd as Record<string, number>)[settings.search.provider] ?? 0;

  const [totals, daily, monthly, runs, models] = await Promise.all([
    db.query<{ period: string; ai: string; search: string; runs: string }>(
      `with r as (
         select r.*, coalesce(r.started_at, r.created_at) as at, ${SEARCH_COST} as search_cost from agent_runs r
       )
       select p.period,
              coalesce(sum(r.est_cost_usd), 0) as ai, coalesce(sum(r.search_cost), 0) as search, count(r.id) as runs
         from (values ('today'), ('month'), ('last30')) as p(period)
         left join r on (
              (p.period = 'today' and r.at >= (date_trunc('day', now() at time zone $2) at time zone $2))
           or (p.period = 'month' and r.at >= (date_trunc('month', now() at time zone $2) at time zone $2))
           or (p.period = 'last30' and r.at >= now() - interval '30 days'))
        group by p.period`,
      [legacySearchPrice, tz],
    ),
    db.query<{ day: string; ai: string; search: string; runs: string }>(
      `select to_char(coalesce(r.started_at, r.created_at) at time zone $2, 'YYYY-MM-DD') as day,
              sum(r.est_cost_usd) as ai, sum(${SEARCH_COST}) as search, count(*) as runs
         from agent_runs r where coalesce(r.started_at, r.created_at) >= now() - interval '30 days'
        group by 1 order by 1 desc`,
      [legacySearchPrice, tz],
    ),
    db.query<{ month: string; ai: string; search: string; runs: string }>(
      `select to_char(coalesce(r.started_at, r.created_at) at time zone $2, 'YYYY-MM') as month,
              sum(r.est_cost_usd) as ai, sum(${SEARCH_COST}) as search, count(*) as runs
         from agent_runs r where coalesce(r.started_at, r.created_at) >= now() - interval '12 months'
        group by 1 order by 1 desc`,
      [legacySearchPrice, tz],
    ),
    db.query(
      `select r.id, r.kind, r.trigger, r.status, r.started_at, r.finished_at, r.created_at, r.runner, r.runner_url,
              r.est_tokens, r.est_cost_usd as ai_cost, ${SEARCH_COST} as search_cost,
              coalesce(r.search_calls, (r.stats->>'searchCalls')::int, 0) as search_calls,
              (r.search_cost_usd is null) as search_estimated,
              (select count(*)::int from agent_usage u where u.run_id = r.id and u.kind = 'ai') as ai_calls_recorded,
              coalesce((r.stats->>'aiCalls')::int, 0) as ai_calls
         from agent_runs r order by r.created_at desc limit $2`,
      [legacySearchPrice, Math.min(200, Math.max(1, opts.runs ?? 50))],
    ),
    db.query<{ model: string; calls: string; input_tokens: string; output_tokens: string; cost: string }>(
      `select u.model, count(*) as calls, sum(u.input_tokens + u.cache_read_tokens + u.cache_write_tokens) as input_tokens,
              sum(u.output_tokens) as output_tokens, sum(u.cost_usd) as cost
         from agent_usage u where u.kind = 'ai' and u.created_at >= (date_trunc('month', now() at time zone $1) at time zone $1)
        group by u.model order by cost desc`,
      [tz],
    ),
  ]);

  const byPeriod = Object.fromEntries(totals.rows.map((t) => [t.period, { ai: n(t.ai), search: n(t.search), total: n(t.ai) + n(t.search), runs: n(t.runs) }]));
  const empty = { ai: 0, search: 0, total: 0, runs: 0 };
  return {
    timezone: tz,
    totals: { today: byPeriod.today ?? empty, month: byPeriod.month ?? empty, last30: byPeriod.last30 ?? empty },
    limits: {
      maxCostUsdPerRun: settings.limits.maxCostUsdPerRun,
      maxTokensPerRun: settings.limits.maxTokensPerRun,
      maxSearchCallsPerRun: settings.limits.maxSearchCallsPerRun,
      monthlyBudgetUsd: settings.billing.monthlyBudgetUsd,
    },
    pricing: {
      models: settings.ai.provider === "none" ? {} : modelPricesInUse(settings.ai.models),
      search: { provider: settings.search.provider, pricePerCallUsd: legacySearchPrice },
      embeddings: settings.ai.embeddingProvider,
    },
    daily: daily.rows.map((d) => ({ day: d.day, ai: n(d.ai), search: n(d.search), total: n(d.ai) + n(d.search), runs: n(d.runs) })),
    monthly: monthly.rows.map((m) => ({ month: m.month, ai: n(m.ai), search: n(m.search), total: n(m.ai) + n(m.search), runs: n(m.runs) })),
    modelsThisMonth: models.rows.map((m) => ({ model: m.model, calls: n(m.calls), inputTokens: n(m.input_tokens), outputTokens: n(m.output_tokens), cost: n(m.cost) })),
    runs: (runs.rows as Record<string, unknown>[]).map((r) => ({
      ...r,
      runner_url: safeExternalHref(r.runner_url as string | null),
      ai_cost: n(r.ai_cost),
      search_cost: n(r.search_cost),
      total_cost: n(r.ai_cost) + n(r.search_cost),
      est_tokens: n(r.est_tokens),
      search_calls: n(r.search_calls),
      ai_calls: n(r.ai_calls),
      ai_calls_recorded: n(r.ai_calls_recorded),
    })),
  };
}

function modelPricesInUse(models: Record<string, string>) {
  const table = priceTable();
  const out: Record<string, { tasks: string[]; input: number; output: number; listed: boolean }> = {};
  for (const [task, model] of Object.entries(models)) {
    const p = table[model];
    const e = out[model] ?? { tasks: [], input: (p ?? table.default).input, output: (p ?? table.default).output, listed: !!p };
    e.tasks.push(task);
    out[model] = e;
  }
  return out;
}

/** Cost breakdown for one run: by model, by task (stage) and by agent, plus search calls. */
export async function runUsage(db: Db, runId: string) {
  const run = (await db.query("select id, est_tokens, est_cost_usd, search_calls, search_cost_usd, stats from agent_runs where id = $1", [runId])).rows[0] as Record<string, unknown> | undefined;
  if (!run) throw new ServiceError(404, "Run not found");
  const group = (col: string) =>
    db.query<{ key: string | null; calls: string; input_tokens: string; output_tokens: string; cost: string }>(
      `select ${col} as key, sum(calls) as calls, sum(input_tokens + cache_read_tokens + cache_write_tokens) as input_tokens,
              sum(output_tokens) as output_tokens, sum(cost_usd) as cost
         from agent_usage where run_id = $1 and kind = 'ai' group by 1 order by sum(cost_usd) desc`,
      [runId],
    );
  const [byModel, byTask, byAgent, search] = await Promise.all([
    group("model"),
    group("task"),
    group("coalesce(agent, 'other')"),
    db.query<{ provider: string; calls: string; cost: string }>("select provider, sum(calls) as calls, sum(cost_usd) as cost from agent_usage where run_id = $1 and kind = 'search' group by provider", [runId]),
  ]);
  const rows = (r: { rows: { key: string | null; calls: string; input_tokens: string; output_tokens: string; cost: string }[] }) =>
    r.rows.map((x) => ({ key: x.key ?? "unknown", calls: n(x.calls), inputTokens: n(x.input_tokens), outputTokens: n(x.output_tokens), cost: n(x.cost) }));
  return {
    recorded: byModel.rows.length > 0 || search.rows.length > 0,
    byModel: rows(byModel),
    byTask: rows(byTask),
    byAgent: rows(byAgent),
    search: search.rows.map((s) => ({ provider: s.provider, calls: n(s.calls), cost: n(s.cost) })),
  };
}

/**
 * The live view: the active run (or the given/latest run) with its progress and the log lines after `after`.
 * Polled every few seconds by the admin view while a run is in progress.
 */
export async function liveRun(db: Db, opts: { runId?: string | null; after?: number } = {}) {
  const run = (await db.query(
    `select r.id, r.slot_key, r.kind, r.trigger, r.status, r.attempt, r.started_at, r.finished_at, r.heartbeat_at, r.created_at,
            r.current_stage, r.progress, r.runner, r.runner_url, r.stats, r.est_tokens, r.est_cost_usd, r.search_calls, r.search_cost_usd, r.error,
            extract(epoch from (now() - r.heartbeat_at))::int as heartbeat_age_s,
            (select count(*)::int from agent_errors e where e.run_id = r.id) as error_count
       from agent_runs r
      where ($1::uuid is not null and r.id = $1::uuid)
         or ($1::uuid is null and r.id = (select id from agent_runs order by (status in ('running','queued')) desc, created_at desc limit 1))`,
    [opts.runId ?? null],
  )).rows[0] as ({ id: string; status: string } & Record<string, unknown>) | undefined;
  if (!run) return { run: null, events: [], cursor: opts.after ?? 0 };
  const after = Math.max(0, Math.floor(opts.after ?? 0));
  const events = (await db.query<{ id: string; level: string; stage: string; message: string; data: unknown; created_at: string }>(
    "select id, level, stage, message, data, created_at from agent_events where run_id = $1 and id > $2 order by id limit 500",
    [run.id, after],
  )).rows.map((e) => ({ ...e, id: Number(e.id) }));
  const active = run.status === "running" || run.status === "queued";
  const age = run.heartbeat_age_s == null ? null : Number(run.heartbeat_age_s);
  return {
    run: {
      ...run,
      runner_url: safeExternalHref(run.runner_url as string | null),
      est_cost_usd: n(run.est_cost_usd),
      search_cost_usd: run.search_cost_usd == null ? null : n(run.search_cost_usd),
      active,
      stale: active && (age == null || age > STALE_AFTER_SECONDS),
    },
    events,
    cursor: events.length ? events[events.length - 1].id : after,
  };
}
