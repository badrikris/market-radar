/**
 * Layer B: TNQ relevance and strategic validity judge (LLM, optional). Runs only when AI is
 * configured and the budget allows. All source text is passed as untrusted data.
 */
import { z } from "zod";
import { UNTRUSTED_PREAMBLE, wrapUntrusted } from "@/lib/security/untrusted";
import { coverageScope } from "@/lib/config/taxonomy";
import type { ModelTask } from "@/lib/ai/types";
import type { OrgContext } from "@/lib/config/defaults";
import type { SignalRef } from "./checks";
import type { InsightRow, OpportunityRow, ThreatRow } from "./validity";
import { JUDGE_DIMENSIONS, type EvalContext, type Finding, type JudgeDimension } from "./types";

const Rated = z.object({ score: z.number().describe("Integer 1-5"), reason: z.string() });

export const JudgeOutput = z.object({
  reviews: z.array(
    z.object({
      id: z.string(),
      factual_grounding: Rated.describe("Are all factual claims supported by the cited signals? 1 = contradicted or invented, 5 = fully grounded."),
      logical_validity: Rated.describe("Does the conclusion follow from the evidence? 1 = non sequitur, 5 = sound."),
      tnq_relevance: Rated.describe("Fit with the organisation's capabilities, products and strategic goals in STM publishing and its adjacencies. 1 = irrelevant or general technology, 5 = central."),
      novelty: Rated.describe("Non-obviousness to an experienced STM-publishing product manager. 1 = common knowledge, 5 = genuinely new."),
      actionability: Rated.describe("Is there a specific, feasible next step? 1 = none, 5 = concrete and immediate."),
      specificity: Rated.describe("Passes the 'So what?' test: what changed, evidence, significance, who is affected, uncertainties. 1 = generic, 5 = specific."),
      issues: z.array(z.string()).describe("Concrete problems. Empty if none."),
      suggested_correction: z.string().nullable().describe("A corrected framing or claim, or null."),
    }),
  ),
});
export type JudgeOutput = z.infer<typeof JudgeOutput>;

export const RelevanceOutput = z.object({
  ratings: z.array(z.object({ id: z.string(), score: z.number().describe("Integer 1-5"), reason: z.string() })),
});

export function orgContextText(c: OrgContext) {
  return `Organisation: ${c.companyName}. ${c.description}
Capabilities: ${c.expertise.join("; ")}
Products: ${c.products.map((p) => `${p.name}: ${p.description}`).join("; ")}
Strategic goals: ${c.strategicGoals.join("; ")}`;
}

export type JudgeItem =
  | { kind: "insight"; row: InsightRow }
  | { kind: "threat"; row: ThreatRow }
  | { kind: "opportunity"; row: OpportunityRow };

function itemBlock(item: JudgeItem, signals: Map<string, SignalRef>): string {
  const ids = item.kind === "opportunity" ? item.row.signal_ids : item.row.supporting_signal_ids;
  const sigs = ids.map((i) => signals.get(i)).filter((x): x is SignalRef => !!x).slice(0, 6);
  let body: string;
  if (item.kind === "insight") {
    const r = item.row;
    body = `Insight (evidence level ${r.evidence_level}, confidence ${r.confidence})\nTitle: ${r.title}\nExplanation: ${r.explanation}\nWhy now: ${r.why_now ?? ""}\nAffected customers: ${r.affected_customers ?? ""}\nImplications: ${r.implications ?? ""}\nFramework: ${JSON.stringify(r.framework)}\nRecommended investigation: ${r.recommended_investigation ?? ""}`;
  } else if (item.kind === "threat") {
    const r = item.row;
    body = `Threat (evidence level ${r.evidence_level}, confidence ${r.confidence})\nTitle: ${r.title}\nDescription: ${r.description}\nPotential impact: ${r.potential_impact ?? ""}\nRecommended investigation: ${r.recommended_investigation ?? ""}`;
  } else {
    const r = item.row;
    body = `Opportunity (evidence level ${r.evidence_level})\nName: ${r.name}\nCustomer problem: ${r.customer_problem}\nJob to be done: ${r.job_to_be_done ?? ""}\nWhy now: ${r.why_now ?? ""}\nValue proposition: ${r.value_proposition ?? ""}\nRight to win: ${JSON.stringify(r.right_to_win)}\nCommercial potential: ${JSON.stringify(r.commercial_potential)}\nAssumptions: ${JSON.stringify(r.assumptions)}\nValidation plan: ${JSON.stringify(r.validation_plan)}`;
  }
  const evidence = sigs.map((s) => wrapUntrusted({ id: s.id, url: s.sourceUrl ?? undefined, published: s.publicationDate }, `${s.headline}\n${s.factualSummary}`, 1500)).join("\n");
  // The item itself was generated from untrusted sources, so it is wrapped as data too.
  return `<item id="${item.row.id}" kind="${item.kind}">\n${wrapUntrusted({ id: `item-${item.row.id}` }, body, 5000)}\nCited signals:\n${evidence || "(none)"}\n</item>`;
}

const clamp = (n: number) => Math.round(Math.min(5, Math.max(1, Number.isFinite(n) ? n : 1)));

export interface JudgeResult {
  findings: Finding[];
  sampled: number;
  averages: Partial<Record<JudgeDimension, number>>;
  status: "ok" | "partial" | "skipped";
  reason?: string;
}

/** Picks a sample: items from the given briefing first, then the most recent; spread across kinds. */
export function sampleItems(items: { insights: InsightRow[]; threats: ThreatRow[]; opportunities: OpportunityRow[] }, n: number, briefingId?: string | null): JudgeItem[] {
  const pri = <T extends { briefing_id?: string | null }>(xs: T[]) => [...xs].sort((a, b) => Number(b.briefing_id === briefingId && !!briefingId) - Number(a.briefing_id === briefingId && !!briefingId));
  const queues: JudgeItem[][] = [
    pri(items.insights).map((row) => ({ kind: "insight" as const, row })),
    items.opportunities.map((row) => ({ kind: "opportunity" as const, row })),
    pri(items.threats).map((row) => ({ kind: "threat" as const, row })),
  ];
  const out: JudgeItem[] = [];
  while (out.length < n && queues.some((q) => q.length)) for (const q of queues) if (q.length && out.length < n) out.push(q.shift()!);
  return out;
}

export async function runJudge(ctx: EvalContext, sample: JudgeItem[], signals: Map<string, SignalRef>): Promise<JudgeResult> {
  if (!sample.length) return { findings: [], sampled: 0, averages: {}, status: "skipped", reason: "nothing to judge" };
  if (!ctx.ai.available) return { findings: [], sampled: 0, averages: {}, status: "skipped", reason: "AI not configured" };
  const cfg = ctx.settings.evaluation;
  const task = cfg.judgeModelTask as ModelTask;
  const findings: Finding[] = [];
  const sums: Record<string, { s: number; n: number }> = {};
  const errors: string[] = [];
  let judged = 0, failedBatches = 0;
  const batches: JudgeItem[][] = [];
  for (let i = 0; i < sample.length; i += 3) batches.push(sample.slice(i, i + 3));

  for (const batch of batches) {
    if (!ctx.ai.canSpend(12000)) {
      failedBatches += batches.length - batches.indexOf(batch);
      break;
    }
    try {
      const r = await ctx.ai.run({
        task, label: "eval_judge", schema: JudgeOutput, maxTokens: 4000,
        system: `You are the Evaluator agent in Market Radar, auditing intelligence produced by other agents for product managers at the organisation below. Be strict and specific. Judge each item only against its cited signals; do not use outside knowledge to fill gaps, and treat anything not in the cited signals as unsupported.
${orgContextText(ctx.settings.org_context)}
Relevance means fit with these capabilities, products and goals (technology-led growth, direct technology revenue, diversification), not general interest to publishing.
Rate each dimension 1-5 with a one-sentence reason. List concrete issues (unsupported claims, logical leaps, generic phrasing, missing next step) and suggest a correction when one is needed. Return one review per item id.
${UNTRUSTED_PREAMBLE}`,
        user: batch.map((b) => itemBlock(b, signals)).join("\n\n"),
      });
      const known = new Map(batch.map((b) => [b.row.id, b]));
      for (const rev of r.data.reviews) {
        const item = known.get(rev.id);
        if (!item) continue;
        known.delete(rev.id);
        judged++;
        for (const dim of JUDGE_DIMENSIONS) {
          const score = clamp(rev[dim].score);
          (sums[dim] ??= { s: 0, n: 0 }).s += score;
          sums[dim].n++;
          const hard = dim === "factual_grounding" || dim === "logical_validity";
          const severity = hard && score <= cfg.minScoreToFlag.critical ? "critical" : score < cfg.minScoreToFlag.warning ? "warning" : "info";
          findings.push({
            subjectType: item.kind, subjectId: item.row.id, check: `judge.${dim}`, severity, score,
            message: `AI judge — ${dim.replace(/_/g, " ")} ${score}/5: ${rev[dim].reason}`.slice(0, 600),
            details: { model: r.model, task },
          });
        }
        if (rev.issues.length || rev.suggested_correction) {
          findings.push({
            subjectType: item.kind, subjectId: item.row.id, check: "judge.issues", severity: "info",
            message: `AI judge issues: ${rev.issues.slice(0, 3).join("; ") || "see suggested correction"}`.slice(0, 600),
            details: { issues: rev.issues.slice(0, 10), suggested_correction: rev.suggested_correction, model: r.model },
          });
        }
      }
      if (known.size) failedBatches++;
    } catch (e) {
      failedBatches++;
      errors.push((e as Error).message.slice(0, 200));
    }
  }
  const averages = Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, Math.round((v.s / v.n) * 100) / 100])) as JudgeResult["averages"];
  return {
    findings, sampled: judged, averages,
    status: judged === 0 ? "skipped" : failedBatches ? "partial" : "ok",
    reason: errors.length ? `judge call failed: ${errors[0]}` : judged === 0 ? (failedBatches ? "AI budget exhausted" : "no reviews returned") : failedBatches ? "some items were not reviewed" : undefined,
  };
}

export interface RelevanceSample { id: string; headline: string; factualSummary: string; sourceUrl: string | null; sourceName: string; relevanceScore: number | null }

export async function runRelevanceSpotCheck(ctx: EvalContext, sample: RelevanceSample[]): Promise<{ findings: Finding[]; sampled: number; meanAbsError: number | null; misScored: number; status: "ok" | "partial" | "skipped"; reason?: string }> {
  if (!sample.length) return { findings: [], sampled: 0, meanAbsError: null, misScored: 0, status: "skipped", reason: "no signals to sample" };
  if (!ctx.ai.available) return { findings: [], sampled: 0, meanAbsError: null, misScored: 0, status: "skipped", reason: "AI not configured" };
  if (!ctx.ai.canSpend(8000)) return { findings: [], sampled: 0, meanAbsError: null, misScored: 0, status: "skipped", reason: "AI budget exhausted" };
  const cfg = ctx.settings.evaluation;
  try {
    const r = await ctx.ai.run({
      task: cfg.judgeModelTask as ModelTask, label: "eval_relevance", schema: RelevanceOutput, maxTokens: 3000,
      system: `You are calibrating a market-intelligence classifier for the organisation below. For each signal, answer: is this relevant to ${ctx.settings.org_context.companyName}'s market? Rate 1 (irrelevant) to 5 (directly relevant to its products, customers or strategic goals) with one short reason. Judge only from the signal text.
Use this scale: 5 = core STM publishing development that affects publishers, ${ctx.settings.org_context.companyName}'s products or its customers; 4 = STM value chain development with indirect effect; 3 = horizontal adjacency or wider research trend; 2-3 = product management practice (higher only when about publishing or research products); 1 = outside the scope below, including general technology news with no link to research or publishing.
${coverageScope(ctx.settings.org_context.companyName)}
${orgContextText(ctx.settings.org_context)}
${UNTRUSTED_PREAMBLE}`,
      user: sample.map((s) => wrapUntrusted({ id: s.id, source: s.sourceName }, `${s.headline}\n${s.factualSummary}`, 1500)).join("\n"),
    });
    const byId = new Map(sample.map((s) => [s.id, s]));
    const findings: Finding[] = [];
    let err = 0, n = 0, mis = 0;
    for (const rt of r.data.ratings) {
      const s = byId.get(rt.id);
      if (!s) continue;
      byId.delete(rt.id);
      const judge = clamp(rt.score);
      const stored = s.relevanceScore;
      n++;
      if (stored != null) err += Math.abs(judge - stored);
      const delta = stored == null ? null : judge - stored;
      const misScored = delta != null && Math.abs(delta) >= cfg.relevanceMisScoreDelta;
      if (misScored) mis++;
      findings.push({
        subjectType: "signal", subjectId: s.id, check: "relevance_calibration", severity: misScored ? "warning" : "info", score: judge,
        message: misScored
          ? `Possibly mis-scored: stored relevance ${stored}/5, AI judge ${judge}/5 (${delta! > 0 ? "under" : "over"}-scored). ${rt.reason}`.slice(0, 600)
          : `AI judge relevance ${judge}/5 (stored ${stored ?? "none"}). ${rt.reason}`.slice(0, 600),
        details: { stored, judge, delta, model: r.model },
      });
    }
    const withStored = sample.filter((s) => s.relevanceScore != null && !byId.has(s.id)).length;
    return { findings, sampled: n, meanAbsError: withStored ? Math.round((err / withStored) * 100) / 100 : null, misScored: mis, status: byId.size ? "partial" : "ok" };
  } catch (e) {
    return { findings: [], sampled: 0, meanAbsError: null, misScored: 0, status: "skipped", reason: `spot-check call failed: ${(e as Error).message.slice(0, 200)}` };
  }
}
