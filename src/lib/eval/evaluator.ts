/**
 * Agent 8 — Evaluator. Audits intelligence validity (deterministic), TNQ relevance and strategic
 * validity (LLM judge, optional) and feed relevance/hygiene. Records findings; it never rewrites
 * content. The only actions it takes are retracting unsupported insights and downgrading evidence
 * levels that deterministic rules prove are overclaimed, each recorded as a finding.
 */
import type { Db } from "@/lib/db/types";
import { getAllSettings } from "@/lib/repo/settings";
import { AiGateway, resolveAi } from "@/lib/ai/gateway";
import type { AiProvider } from "@/lib/ai/types";
import { runValidityChecks } from "./validity";
import { runJudge, runRelevanceSpotCheck, sampleItems, type RelevanceSample } from "./judge";
import { evaluateFeed, feedHygiene } from "./feed";
import type { EvalContext, EvalSummary, Finding } from "./types";

export interface EvaluationOptions {
  briefingId?: string | null;
  kind?: "pipeline" | "manual";
  createdBy?: string | null;
  /** Use an eval_runs row created beforehand (e.g. by the API before running in the background). */
  evalRunId?: string;
}

export async function createEvalRun(db: Db, opts: EvaluationOptions & { runId?: string | null }): Promise<string> {
  const r = await db.query<{ id: string }>(
    "insert into eval_runs(run_id, briefing_id, kind, status, created_by) values ($1,$2,$3,'running',$4) returning id",
    [opts.runId ?? null, opts.briefingId ?? null, opts.kind ?? (opts.runId ? "pipeline" : "manual"), opts.createdBy ?? null],
  );
  return r.rows[0].id;
}

async function saveFindings(db: Db, evalRunId: string, findings: Finding[]) {
  for (let i = 0; i < findings.length; i += 100) {
    const chunk = findings.slice(i, i + 100);
    const params: unknown[] = [];
    const values = chunk.map((x, k) => {
      params.push(evalRunId, x.subjectType, x.subjectId, x.check, x.severity, x.score ?? null, x.message.slice(0, 1000), JSON.stringify(x.details ?? {}));
      const b = k * 8;
      return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8})`;
    });
    await db.query(`insert into eval_findings(eval_run_id, subject_type, subject_id, check_name, severity, score, message, details) values ${values.join(",")}`, params);
  }
}

async function relevanceSample(db: Db, n: number, now: Date): Promise<RelevanceSample[]> {
  if (n <= 0) return [];
  // Stratified: half from the top of the stored relevance scale, half from the bottom, recent first.
  const rows = (await db.query<{ id: string; headline: string; factual_summary: string; source_url: string | null; source_name: string; relevance_score: number | null }>(
    `(select id, coalesce(curated_headline, original_headline) as headline, factual_summary, source_url, source_name, relevance_score
        from market_signals where discovered_at > $1::timestamptz - interval '14 days' order by relevance_score desc nulls last, discovered_at desc limit $2)
     union
     (select id, coalesce(curated_headline, original_headline) as headline, factual_summary, source_url, source_name, relevance_score
        from market_signals where discovered_at > $1::timestamptz - interval '14 days' order by relevance_score asc nulls first, discovered_at desc limit $3)`,
    [now.toISOString(), Math.ceil(n / 2), Math.floor(n / 2)])).rows;
  return rows.slice(0, n).map((r) => ({ id: r.id, headline: r.headline, factualSummary: r.factual_summary, sourceUrl: r.source_url, sourceName: r.source_name, relevanceScore: r.relevance_score }));
}

export async function runEvaluation(ctx: EvalContext, opts: EvaluationOptions = {}): Promise<{ evalRunId: string; summary: EvalSummary }> {
  const { db, settings, now } = ctx;
  const evalRunId = opts.evalRunId ?? (await createEvalRun(db, { ...opts, runId: ctx.runId ?? null, kind: opts.kind ?? (ctx.runId ? "pipeline" : "manual") }));
  const calls0 = ctx.ai.calls;
  const errors: string[] = [];
  try {
    const findings: Finding[] = [];

    // A. Deterministic validity (always).
    const validity = await runValidityChecks(db, settings, now);
    findings.push(...validity.findings);
    const totalItems = validity.checked.insights + validity.checked.opportunities + validity.checked.threats;

    // B. LLM judge and relevance spot-check (optional).
    const cfg = settings.evaluation;
    const sample = cfg.sampleSize > 0 ? sampleItems(validity, cfg.sampleSize, opts.briefingId) : [];
    const judge = cfg.sampleSize > 0
      ? await runJudge(ctx, sample, validity.signals)
      : { findings: [], sampled: 0, averages: {}, status: "skipped" as const, reason: "disabled (sample size 0)" };
    findings.push(...judge.findings);
    const relevance = cfg.signalSampleSize > 0
      ? await runRelevanceSpotCheck(ctx, await relevanceSample(db, cfg.signalSampleSize, now))
      : { findings: [], sampled: 0, meanAbsError: null, misScored: 0, status: "skipped" as const, reason: "disabled (sample size 0)" };
    findings.push(...relevance.findings);

    // C. Feed relevance (aggregate) and hygiene.
    const feed = await evaluateFeed(db, settings, now).catch((e) => {
      errors.push(`feed: ${(e as Error).message}`);
      return { status: "skipped" as const, reason: "feed evaluation failed", users: 0, metrics: {}, suppressed: [], findings: [] as Finding[] };
    });
    findings.push(...feed.findings);
    const hygiene = await feedHygiene(db, now);
    findings.push(...hygiene.findings);

    await saveFindings(db, evalRunId, findings);
    const counts = { info: 0, warning: 0, critical: 0 };
    for (const x of findings) counts[x.severity]++;
    const summary: EvalSummary = {
      validity: {
        checked: validity.checked,
        passRate: totalItems ? Math.round((validity.passed / totalItems) * 1000) / 1000 : null,
        cleanRate: totalItems ? Math.round((validity.clean / totalItems) * 1000) / 1000 : null,
        actions: validity.actions,
      },
      judge: { status: judge.status, reason: judge.reason, sampled: judge.sampled, averages: judge.averages },
      relevance: { status: relevance.status, reason: relevance.reason, sampled: relevance.sampled, meanAbsError: relevance.meanAbsError, misScored: relevance.misScored },
      feed: { status: feed.status, reason: feed.reason, users: feed.users, metrics: feed.metrics, targets: cfg.feedTargets, suppressed: feed.suppressed },
      hygiene: hygiene.counts,
      counts,
      aiCalls: ctx.ai.calls - calls0,
    };
    await db.query("update eval_runs set status = $2, summary = $3, error = $4, finished_at = now() where id = $1", [evalRunId, errors.length ? "partial" : "succeeded", JSON.stringify(summary), errors.join("; ") || null]);
    return { evalRunId, summary };
  } catch (e) {
    await db.query("update eval_runs set status = 'failed', error = $2, finished_at = now() where id = $1", [evalRunId, (e as Error).message.slice(0, 1000)]);
    throw e;
  }
}

/** On-demand evaluation outside a pipeline run (API, CLI). Has its own AI budget from the run limits. */
export async function evaluateNow(db: Db, opts: EvaluationOptions & { provider?: AiProvider | null; now?: Date } = {}) {
  const settings = await getAllSettings(db);
  const provider = opts.provider !== undefined ? opts.provider : resolveAi(settings.ai).provider;
  const ai = new AiGateway(provider, settings.ai, settings.limits);
  return runEvaluation({ db, settings, ai, now: opts.now ?? new Date(), runId: null }, { ...opts, kind: "manual" });
}
