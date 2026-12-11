import { hostOf } from "@/lib/ingest/url";
import { THEMES } from "@/lib/config/taxonomy";
import { UNTRUSTED_PREAMBLE } from "@/lib/security/untrusted";
import { capEvidenceLevel, filterKnownIds, groundDeep, isGeneric } from "@/lib/intel/grounding";
import { scoreOpportunity } from "@/lib/intel/scoring";
import { AnalystOutput, CriticOutput, ExplorerOutput, type OpportunityBrief } from "../schemas";
import type { RunContext } from "../context";

interface SignalForSynthesis {
  id: string;
  headline: string;
  factual_summary: string;
  why_it_matters: string | null;
  organisations: string[];
  category: string;
  themes: string[];
  source_name: string;
  source_url: string;
  related_source_urls: { url: string; syndicated?: boolean }[];
  publication_date: string | null;
  overall_score: number;
  version: number;
  last_material_change: string | null;
  is_adjacent: boolean;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60);

/** Distinct non-syndicated hosts across signals: the basis for evidence-level caps. */
export function independentHosts(signals: Pick<SignalForSynthesis, "source_url" | "related_source_urls">[]) {
  const hosts = new Set<string>();
  for (const s of signals) {
    hosts.add(hostOf(s.source_url));
    for (const r of s.related_source_urls ?? []) if (!r.syndicated) hosts.add(hostOf(r.url));
  }
  return hosts.size;
}

/** Deterministic theme tracking. Works without AI: counts independent developments per theme. */
export async function updateThemesHeuristic(ctx: RunContext) {
  await ctx.step("analyst", "theme_tracking", async () => {
    const rows = (await ctx.db.query<{ theme: string; ids: string[]; orgs: string[]; first_seen: string; last_seen: string; n: number; recent: number }>(
      `select t.theme, array_agg(s.id) as ids, array_agg(distinct o) filter (where o is not null) as orgs,
              min(s.discovered_at) as first_seen, max(s.discovered_at) as last_seen, count(distinct s.event_id)::int as n,
              count(distinct s.event_id) filter (where s.discovered_at > $1::timestamptz - interval '7 days')::int as recent
         from market_signals s cross join lateral unnest(s.themes) as t(theme) left join lateral unnest(s.organisations) as o on true
        where s.discovered_at > $1::timestamptz - interval '45 days'
        group by t.theme`,
      [ctx.now.toISOString()],
    )).rows;
    for (const r of rows) {
      if (r.n < 2) continue; // a theme needs at least two independent developments
      const def = THEMES[r.theme];
      const name = def?.name ?? r.theme.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
      const t = await ctx.db.query<{ id: string }>(
        `insert into themes(slug, name, organisations, independent_developments, first_seen_at, last_seen_at, status, updated_at)
         values ($1,$2,$3,$4,$5,$6,$7, now())
         on conflict (slug) do update set organisations = excluded.organisations, independent_developments = excluded.independent_developments,
           last_seen_at = excluded.last_seen_at, status = excluded.status, updated_at = now()
         returning id`,
        [r.theme, name, (r.orgs ?? []).slice(0, 20), r.n, r.first_seen, r.last_seen, r.recent >= Math.max(2, r.n / 2) ? "emerging" : "established"],
      );
      for (const sid of [...new Set(r.ids)]) {
        await ctx.db.query("insert into theme_signals(theme_id, signal_id) values ($1,$2) on conflict do nothing", [t.rows[0].id, sid]);
      }
      ctx.stats.themesUpdated++;
    }
    return { themes: rows.length };
  });
}

async function loadRunSignals(ctx: RunContext): Promise<SignalForSynthesis[]> {
  return (await ctx.db.query<SignalForSynthesis>(
    `select id, coalesce(curated_headline, original_headline) as headline, factual_summary, why_it_matters, organisations, category, themes,
            source_name, source_url, related_source_urls, publication_date, overall_score, version, last_material_change, is_adjacent
       from market_signals where updated_at >= $1 order by overall_score desc limit 45`,
    [ctx.lookbackFrom.toISOString()],
  )).rows;
}

function signalBlock(s: SignalForSynthesis) {
  const corroboration = 1 + (s.related_source_urls ?? []).filter((r) => !r.syndicated).length;
  return `<signal id="${s.id}" score="${s.overall_score}" category="${s.category}" sources="${corroboration}" version="${s.version}">
headline: ${s.headline}
organisations: ${s.organisations.join(", ")}
facts: ${s.factual_summary}
${s.last_material_change ? `latest material change: ${s.last_material_change}\n` : ""}source: ${s.source_name} (${s.publication_date ?? "date unknown"})
</signal>`;
}

function orgContextBlock(ctx: RunContext) {
  const c = ctx.settings.org_context;
  return `Organisation: ${c.companyName}. ${c.description}
Capabilities: ${c.expertise.join("; ")}
Products: ${c.products.map((p) => `${p.name}: ${p.description}`).join("; ")}
Strategic goals: ${c.strategicGoals.join("; ")}
Look for opportunities across the whole publishing value chain and adjacent markets, not only enhancements to existing products.`;
}

const RULES = `Rules:
- Use only the signals provided. Reference them by id. Never invent facts, figures, quotations, organisations or links.
- Separate facts from interpretation. Every insight must pass the "So what?" test: state what changed, the evidence, why it matters, who is affected, and what remains uncertain.
- Avoid generic statements ("AI is revolutionising publishing", "the market is evolving rapidly", "monitor the market closely").
- Increasing article volume is not evidence of increasing commercial demand.
- Evidence levels: 1 hypothesis; 2 emerging signal; 3 supported insight (multiple independent credible sources). You may not assign level 4.
- Do not infer strategy from isolated job postings. Community discussion is anecdotal unless corroborated.
- Use concise, plain business English.
${UNTRUSTED_PREAMBLE}`;

export interface SynthesisResult {
  briefingId: string;
  insightIds: string[];
  opportunityIds: string[];
}

/** Agents 4–6: Market Analyst, Opportunity Explorer and Critic, then the briefing. */
export async function runSynthesis(ctx: RunContext, briefingId: string): Promise<SynthesisResult> {
  const result: SynthesisResult = { briefingId, insightIds: [], opportunityIds: [] };
  const signals = await loadRunSignals(ctx);
  if (!ctx.ai.available) {
    ctx.stats.stagesSkipped.push("analyst, opportunity explorer, critic (AI not configured)");
    return result;
  }
  if (signals.length === 0) return result;
  const known = new Set(signals.map((s) => s.id));
  const byId = new Map(signals.map((s) => [s.id, s]));
  const allowedUrls = new Set(signals.flatMap((s) => [s.source_url, ...(s.related_source_urls ?? []).map((r) => r.url)]));
  const sourceTexts = signals.map((s) => `${s.headline}\n${s.factual_summary}`);

  const previous = ctx.kind === "evening"
    ? (await ctx.db.query<{ executive_summary: { what_changed: string }[] }>("select executive_summary from briefings where kind in ('morning','initial') and created_at < $1 order by created_at desc limit 1", [ctx.now.toISOString()])).rows[0]
    : undefined;
  const existingInsights = (await ctx.db.query<{ id: string; title: string }>("select id, title from insights where status = 'active' order by updated_at desc limit 20")).rows;

  // ── Agent 4: Market Analyst
  let analysis: AnalystOutput | null = null;
  try {
    const r = await ctx.step("analyst", "synthesis", () =>
      ctx.ai.run({
        task: "synthesis",
        label: "analyst",
        schema: AnalystOutput,
        maxTokens: 12000,
        system: `You are the Market Analyst agent in Market Radar. Interpret significant developments, connect signals across companies and industries, and explain implications for customers and for the organisation below.
Focus on STM and scholarly publishing and its adjacent markets. Signals with category="product_management" are product management practice articles, not market events: use them to sharpen the questions for product managers and the suggested investigations (for example a discovery method worth applying), but never cite them as evidence that the market changed.
${orgContextBlock(ctx)}
${RULES}`,
        user: `Briefing type: ${ctx.kind}. Window: ${ctx.lookbackFrom.toISOString()} to ${ctx.now.toISOString()}.
${ctx.kind === "evening" ? `This is the evening briefing. Focus on what changed since the morning. Do not repeat these morning points unless there is new evidence:\n${(previous?.executive_summary ?? []).map((p) => `- ${p.what_changed}`).join("\n") || "(no morning briefing)"}\n` : ""}
Existing active insights (update one by id instead of duplicating it): ${existingInsights.map((i) => `${i.id}: ${i.title}`).join(" | ") || "none"}

Produce: 3-5 executive summary points; only insights that are genuinely significant (not one per article); recurring themes across multiple signals (supporting and contradicting); threats to the organisation; specific recommended investigations (who to speak to, what to compare); 3-5 thought-provoking questions for product managers that encourage independent judgement.

Signals:
${signals.map(signalBlock).join("\n")}`,
      }));
    analysis = groundDeep(r.data, allowedUrls, sourceTexts);
  } catch (e) {
    await ctx.error("analyst", "Synthesis failed", (e as Error).message);
  }

  if (analysis) {
    const exec = analysis.executive_summary
      .map((p) => ({ ...p, signal_ids: filterKnownIds(p.signal_ids, known) }))
      .filter((p) => p.signal_ids.length > 0 && !isGeneric(p.what_changed))
      .slice(0, 5);
    const investigations = analysis.investigations.map((i) => ({ ...i, signal_ids: filterKnownIds(i.signal_ids, known) })).filter((i) => !isGeneric(i.action)).slice(0, 8);
    await ctx.db.query("update briefings set executive_summary = $2, investigations = $3, pm_questions = $4 where id = $1", [briefingId, JSON.stringify(exec), JSON.stringify(investigations), JSON.stringify(analysis.pm_questions.slice(0, 5))]);

    for (const ins of analysis.insights) {
      const ids = filterKnownIds(ins.supporting_signal_ids, known);
      if (!ids.length || isGeneric(ins.title + " " + ins.explanation)) continue;
      const level = capEvidenceLevel(ins.evidence_level, independentHosts(ids.map((i) => byId.get(i)!)));
      const existingId = ins.updates_existing_insight_id && existingInsights.some((e) => e.id === ins.updates_existing_insight_id) ? ins.updates_existing_insight_id : null;
      if (existingId) {
        await ctx.db.query(
          `update insights set title=$2, explanation=$3, why_now=$4, supporting_signal_ids = (select array(select distinct unnest(supporting_signal_ids || $5::uuid[]))),
             affected_customers=$6, implications=$7, framework=$8, evidence_level=$9, confidence=$10, recommended_investigation=$11, briefing_id=$12, updated_at=now() where id=$1`,
          [existingId, ins.title, ins.explanation, ins.why_now, ids, ins.affected_customers, ins.potential_implications, JSON.stringify(ins.framework), level, ins.confidence, ins.recommended_investigation, briefingId],
        );
        result.insightIds.push(existingId);
      } else {
        const r = await ctx.db.query<{ id: string }>(
          `insert into insights(briefing_id, title, explanation, why_now, supporting_signal_ids, affected_customers, implications, framework, evidence_level, confidence, recommended_investigation)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
          [briefingId, ins.title, ins.explanation, ins.why_now, ids, ins.affected_customers, ins.potential_implications, JSON.stringify(ins.framework), level, ins.confidence, ins.recommended_investigation],
        );
        result.insightIds.push(r.rows[0].id);
      }
      ctx.stats.insightsGenerated++;
    }

    for (const th of analysis.themes) {
      const sup = filterKnownIds(th.supporting_signal_ids, known);
      const con = filterKnownIds(th.contradicting_signal_ids, known);
      if (sup.length < 2) continue;
      const key = Object.entries(THEMES).find(([, v]) => v.name.toLowerCase() === th.name.toLowerCase())?.[0] ?? slug(th.name);
      const t = await ctx.db.query<{ id: string }>(
        `insert into themes(slug, name, description, recent_changes, commercial_implications, updated_at) values ($1,$2,$3,$4,$5, now())
         on conflict (slug) do update set description = excluded.description, recent_changes = excluded.recent_changes, commercial_implications = excluded.commercial_implications, updated_at = now()
         returning id`,
        [key, th.name, th.description, th.recent_changes, th.commercial_implications],
      );
      for (const id of sup) await ctx.db.query("insert into theme_signals(theme_id, signal_id, relation) values ($1,$2,'supporting') on conflict do nothing", [t.rows[0].id, id]);
      for (const id of con) await ctx.db.query("insert into theme_signals(theme_id, signal_id, relation) values ($1,$2,'contradicting') on conflict (theme_id, signal_id) do update set relation = 'contradicting'", [t.rows[0].id, id]);
      await ctx.db.query(`update market_signals set themes = (select array(select distinct unnest(themes || array[$2]::text[]))) where id = any($1::uuid[])`, [sup, key]);
    }

    for (const th of analysis.threats) {
      const ids = filterKnownIds(th.supporting_signal_ids, known);
      if (!ids.length) continue;
      await ctx.db.query(
        `insert into threats(briefing_id, title, description, supporting_signal_ids, potential_impact, affected_business_areas, evidence_level, confidence, recommended_investigation)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [briefingId, th.title, th.description, ids, th.potential_impact, th.affected_business_areas, capEvidenceLevel(th.evidence_level, independentHosts(ids.map((i) => byId.get(i)!))), th.confidence, th.recommended_investigation],
      );
      ctx.stats.threatsGenerated++;
    }
  }

  // ── Agent 5: Opportunity Explorer
  if (ctx.ai.canSpend(15000) && ctx.timeLeft()) {
    const insights = (await ctx.db.query<{ id: string; title: string; explanation: string; supporting_signal_ids: string[] }>("select id, title, explanation, supporting_signal_ids from insights where id = any($1::uuid[])", [result.insightIds])).rows;
    const existingOpps = (await ctx.db.query<{ id: string; name: string; customer_problem: string }>("select id, name, customer_problem from opportunities where status not in ('rejected') order by updated_at desc limit 30")).rows;
    try {
      const r = await ctx.step("opportunity_explorer", "explore", () =>
        ctx.ai.run({
          task: "synthesis",
          label: "explorer",
          schema: ExplorerOutput,
          maxTokens: 14000,
          system: `You are the Opportunity Explorer agent. Turn market evidence into commercial opportunity HYPOTHESES for the organisation below. Frame each opportunity as a customer problem (an opportunity in an opportunity-solution tree), not as a feature.
${orgContextBlock(ctx)}
Method:
- Express the customer problem as a job to be done.
- List assumptions and tag each with its product risk: value (will customers want it), usability (can they use it), feasibility (can we build/deliver it), viability (does it work for our business).
- The validation plan must test the riskiest (high-importance, weakest-evidence) assumptions first with small, fast activities such as customer interviews, concierge tests or pricing conversations.
- Anchor any pricing reasoning on what customers spend today on existing alternatives; state assumptions and calculations; leave estimates null without credible evidence.
- Distinguish direct technology revenue from services revenue. Distinguish confirmed capabilities (listed above) from assumed advantages.
- Scores: 1-5 per dimension or null when evidence is insufficient. Never guess.
- Only propose opportunities supported by at least one provided signal. If an opportunity matches an existing one, return its id in matches_existing_opportunity_id.
${RULES}`,
          user: `Existing opportunities: ${existingOpps.map((o) => `${o.id}: ${o.name}`).join(" | ") || "none"}

Insights from this run:
${insights.map((i) => `- ${i.title}: ${i.explanation} (signals: ${i.supporting_signal_ids.join(", ")})`).join("\n") || "(none)"}

Signals:
${signals.slice(0, 30).map(signalBlock).join("\n")}

Return between zero and four credible opportunities. Zero is acceptable.`,
        }));
      const briefs = groundDeep(r.data, allowedUrls, sourceTexts).opportunities;
      for (const b of briefs) {
        const id = await saveOpportunityBrief(ctx, b, known, byId, existingOpps.map((o) => o.id));
        if (id) result.opportunityIds.push(id);
      }
    } catch (e) {
      await ctx.error("opportunity_explorer", "Opportunity exploration failed", (e as Error).message);
    }
  }

  // ── Agent 6: Critic
  if ((result.insightIds.length || result.opportunityIds.length) && ctx.ai.canSpend(10000)) {
    await runCritic(ctx, result.insightIds, result.opportunityIds, signals);
  }
  return result;
}

export async function saveOpportunityBrief(
  ctx: Pick<RunContext, "db" | "settings" | "stats">,
  b: OpportunityBrief,
  known: Set<string>,
  byId: Map<string, Pick<SignalForSynthesis, "source_url" | "related_source_urls" | "category">>,
  existingIds: string[],
  opts: { origin?: "agent" | "user"; userId?: string | null } = {},
): Promise<string | null> {
  const ids = filterKnownIds(b.supporting_signal_ids, known);
  if (!ids.length) return null;
  const level = capEvidenceLevel(b.evidence_level, independentHosts(ids.map((i) => byId.get(i)!).filter(Boolean)));
  const clamp = (n: number | null) => (n == null || !Number.isFinite(n) ? null : Math.round(Math.min(5, Math.max(1, n))));
  const dims = {
    problemSignificance: clamp(b.scores.problem_significance),
    commercialPotential: clamp(b.scores.commercial_potential),
    evidenceOfDemand: clamp(b.scores.evidence_of_demand),
    rightToWin: clamp(b.scores.right_to_win),
    strategicAlignment: clamp(b.scores.strategic_alignment),
    whyNow: clamp(b.scores.why_now),
  };
  const { score, coverage } = scoreOpportunity(dims, ctx.settings.opportunity_weights);
  // No commercial estimate without stated assumptions.
  const potential = { ...b.commercial_potential, estimate: b.commercial_potential.assumptions.length ? b.commercial_potential.estimate : null, label: "Estimate — unvalidated" };
  const demand = b.evidence_of_demand.map((d) => ({ ...d, signal_id: d.signal_id && known.has(d.signal_id) ? d.signal_id : null }));

  const existing = b.matches_existing_opportunity_id && existingIds.includes(b.matches_existing_opportunity_id) ? b.matches_existing_opportunity_id : null;
  let id: string;
  if (existing) {
    // Reassess an existing opportunity with new evidence; status and human decisions are preserved.
    await ctx.db.query(
      `update opportunities set why_now = $2, evidence_of_demand = evidence_of_demand || $3::jsonb, scores = $4, score = $5, evidence_coverage = $6,
         evidence_level = case when evidence_level = 4 then 4 else greatest(evidence_level, $7) end, updated_at = now() where id = $1`,
      [existing, b.why_now, JSON.stringify(demand), JSON.stringify(dims), score, coverage, level],
    );
    id = existing;
  } else {
    const r = await ctx.db.query<{ id: string }>(
      `insert into opportunities(name, customer_problem, job_to_be_done, why_now, potential_customers, existing_alternatives, evidence_of_demand, value_proposition, right_to_win,
          commercial_models, commercial_potential, risks, assumptions, validation_plan, opportunity_type, target_customers, product_relevance, status, evidence_level,
          scores, score, evidence_coverage, origin, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'new',$18,$19,$20,$21,$22,$23) returning id`,
      [b.name, b.customer_problem, b.job_to_be_done, b.why_now, JSON.stringify(b.potential_customers), b.existing_alternatives, JSON.stringify(demand), b.value_proposition,
        JSON.stringify(b.right_to_win), b.commercial_models, JSON.stringify(potential), JSON.stringify(b.risks), JSON.stringify(b.assumptions), JSON.stringify(b.validation_plan),
        b.opportunity_type, b.target_customers, b.product_relevance, level, JSON.stringify(dims), score, coverage, opts.origin ?? "agent", opts.userId ?? null],
    );
    id = r.rows[0].id;
    ctx.stats.opportunitiesGenerated++;
  }
  for (const sid of ids) {
    await ctx.db.query("insert into opportunity_signals(opportunity_id, signal_id, added_by) values ($1,$2,$3) on conflict do nothing", [id, sid, opts.userId ?? null]);
    await ctx.db.query("update market_signals set related_opportunity_ids = (select array(select distinct unnest(related_opportunity_ids || array[$2]::uuid[]))) where id = $1", [sid, id]);
  }
  return id;
}

async function runCritic(ctx: RunContext, insightIds: string[], oppIds: string[], signals: SignalForSynthesis[]) {
  const insights = (await ctx.db.query<{ id: string; title: string; explanation: string; evidence_level: number; confidence: string; supporting_signal_ids: string[] }>("select id, title, explanation, evidence_level, confidence, supporting_signal_ids from insights where id = any($1::uuid[])", [insightIds])).rows;
  const opps = (await ctx.db.query<{ id: string; name: string; customer_problem: string; value_proposition: string; commercial_potential: unknown; evidence_level: number }>("select id, name, customer_problem, value_proposition, commercial_potential, evidence_level from opportunities where id = any($1::uuid[])", [oppIds])).rows;
  try {
    const r = await ctx.step("critic", "challenge", () =>
      ctx.ai.run({
        task: "deepResearch",
        label: "critic",
        schema: CriticOutput,
        maxTokens: 8000,
        system: `You are the Critic agent. Challenge each insight and opportunity: unsupported conclusions, hidden assumptions, weak or single-source evidence, alternative interpretations, contradictions, and over-stated commercial potential. Recommend a lower evidence level or confidence whenever the evidence does not support the claim. Flag speculation presented as fact.
${UNTRUSTED_PREAMBLE}`,
        user: `Signals available as evidence:\n${signals.slice(0, 30).map(signalBlock).join("\n")}

Insights:\n${insights.map((i) => `[${i.id}] ${i.title} — ${i.explanation} (level ${i.evidence_level}, ${i.confidence}; signals ${i.supporting_signal_ids.join(", ")})`).join("\n") || "none"}

Opportunities:\n${opps.map((o) => `[${o.id}] ${o.name} — problem: ${o.customer_problem}; value: ${o.value_proposition}; potential: ${JSON.stringify(o.commercial_potential)} (level ${o.evidence_level})`).join("\n") || "none"}`,
      }));
    const conf = { low: 0, medium: 1, high: 2 } as const;
    for (const rev of r.data.reviews) {
      const challenge = { alternative_interpretations: rev.alternative_interpretations, assumptions: rev.assumptions, weak_evidence: rev.weak_evidence, contradictions: rev.contradictions, unanswered_questions: rev.unanswered_questions, commercial_challenge: rev.commercial_challenge, speculative: rev.speculative };
      const ins = insights.find((i) => i.id === rev.id);
      if (ins) {
        const level = rev.speculative ? 1 : Math.min(ins.evidence_level, Math.max(1, Math.round(rev.recommended_evidence_level)));
        const confidence = conf[rev.recommended_confidence] < conf[ins.confidence as keyof typeof conf] ? rev.recommended_confidence : ins.confidence;
        await ctx.db.query("update insights set challenge = $2, evidence_level = $3, confidence = $4 where id = $1", [ins.id, JSON.stringify(challenge), level, confidence]);
      }
      const opp = opps.find((o) => o.id === rev.id);
      if (opp) {
        const level = rev.speculative ? 1 : Math.min(opp.evidence_level, Math.max(1, Math.round(rev.recommended_evidence_level)));
        await ctx.db.query("update opportunities set critic = $2, evidence_level = case when evidence_level = 4 then 4 else $3 end where id = $1", [opp.id, JSON.stringify(challenge), level]);
      }
    }
  } catch (e) {
    await ctx.error("critic", "Critic review failed", (e as Error).message);
  }
}
