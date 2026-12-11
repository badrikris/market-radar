import { hostOf } from "@/lib/ingest/url";
import { UNTRUSTED_PREAMBLE, wrapUntrusted } from "@/lib/security/untrusted";
import { verifyQuotes } from "@/lib/intel/grounding";
import { reliabilityToEvidence } from "@/lib/intel/classify";
import { ResearchOutput } from "../schemas";
import { rescoreSignal } from "./process";
import type { RunContext } from "../context";

/**
 * Agent 2 — Researcher (verification part). For the highest-value new or updated signals, checks
 * material claims against all retrieved coverage, records supporting/contradicting evidence and
 * adjusts evidence strength. Quotes that cannot be found verbatim are discarded.
 */
export async function runDeepResearch(ctx: RunContext, signalIds: string[]) {
  if (!ctx.ai.available) {
    ctx.stats.stagesSkipped.push("deep_research (AI not configured)");
    return;
  }
  const max = ctx.settings.limits.maxDeepResearchPerRun;
  const rows = (await ctx.db.query<{ id: string; event_id: string; original_headline: string; source_reliability: string }>(
    "select id, event_id, original_headline, source_reliability from market_signals where id = any($1::uuid[]) and overall_score >= 55 order by overall_score desc limit $2",
    [signalIds, max],
  )).rows;
  for (const s of rows) {
    if (!ctx.ai.canSpend(8000) || !ctx.timeLeft()) break;
    const arts = (await ctx.db.query<{ id: string; url: string; source_name: string; title: string; content_text: string; description: string; is_syndicated: boolean; published_at: string | null }>(
      "select id, url, source_name, title, content_text, description, is_syndicated, published_at from articles where event_id = $1 order by published_at nulls last limit 6", [s.event_id])).rows;
    const texts = arts.map((a) => `${a.title}\n${a.description}\n${a.content_text}`);
    try {
      ctx.stats.deepResearchTasks++;
      const r = await ctx.step("researcher", "verify_claims", () =>
        ctx.ai.run({
          task: "deepResearch",
          label: "research",
          schema: ResearchOutput,
          maxTokens: 3000,
          system: `You are the Researcher agent. Identify the material factual claims about this market event and check each against the provided sources only.
Mark a claim "supported" only if a provided source states it. Never use outside knowledge as evidence. Syndicated copies of one press release are one source, not corroboration.
For each quote, copy text exactly from a source or return null.
${UNTRUSTED_PREAMBLE}`,
          user: `Event: ${s.original_headline}\n\n${arts.map((a) => wrapUntrusted({ id: a.id, url: a.url, source: `${a.source_name}${a.is_syndicated ? " (syndicated copy)" : ""}`, published: a.published_at }, `${a.title}\n${a.description}\n${a.content_text}`, 3500)).join("\n\n")}`,
        }), { subjectId: s.id });
      const known = new Map(arts.map((a) => [a.id, a]));
      const evidence = r.data.claims.map((c) => {
        const q = c.quote ? verifyQuotes(`"${c.quote}"`, texts) : null;
        const sources = c.supporting_source_ids.filter((id) => known.has(id)).map((id) => ({ url: known.get(id)!.url, name: known.get(id)!.source_name }));
        return { claim: c.claim, status: sources.length ? c.status : "unverified", quote: q && q.invalid.length === 0 ? c.quote : null, sources };
      });
      const independent = new Set(arts.filter((a) => !a.is_syndicated).map((a) => hostOf(a.url))).size;
      let strength = reliabilityToEvidence(s.source_reliability, independent);
      if (r.data.contradictions.length) strength = Math.max(1, strength - 1);
      if (r.data.primary_source_found) strength = Math.min(5, strength + 1);
      await ctx.db.query("update market_signals set supporting_evidence = $2, evidence_strength = $3, updated_at = now() where id = $1", [
        s.id, JSON.stringify({ claims: evidence, contradictions: r.data.contradictions, primarySourceFound: r.data.primary_source_found, notes: r.data.notes }), strength,
      ]);
      await rescoreSignal(ctx, s.id);
    } catch (e) {
      await ctx.error("researcher", "Deep research failed", (e as Error).message);
    }
  }
}
