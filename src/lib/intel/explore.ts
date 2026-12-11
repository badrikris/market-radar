import type { Db } from "@/lib/db/types";
import { AiGateway, resolveAi } from "@/lib/ai/gateway";
import type { AiProvider } from "@/lib/ai/types";
import { getAllSettings, type AllSettings } from "@/lib/repo/settings";
import { ExploreSignalOutput, type OpportunityBrief } from "@/lib/pipeline/schemas";
import { independentHosts } from "@/lib/pipeline/agents/synthesis";
import { capEvidenceLevel, filterKnownIds, groundDeep } from "@/lib/intel/grounding";
import { UNTRUSTED_PREAMBLE } from "@/lib/security/untrusted";
import { plain, safeLinks, type SignalRef } from "./queries";

/**
 * On-demand "Explore opportunity" for one signal. Read-only with respect to opportunities:
 * it returns a grounded draft for the user to act on and never creates anything by itself.
 */

export interface ExploreSignal extends SignalRef {
  factual_summary: string;
  organisations: string[];
  themes: string[];
  tnq_products: string[];
  why_it_matters: string | null;
  related_source_urls: { url: string; syndicated?: boolean }[];
}

export interface RelatedSignal extends SignalRef {
  similarity: number | null;
}

export interface ExploreResult {
  signal: ExploreSignal;
  related: RelatedSignal[];
  ai: { configured: boolean; missing: string[] };
  analysis: ExploreSignalOutput | null;
  error: string | null;
}

const SIG_COLS = `id, coalesce(curated_headline, original_headline) as headline, source_url, source_name, publication_date, event_date, category`;

/** Top related historical signals by pgvector cosine distance; falls back to theme/organisation overlap when the signal has no embedding. */
export async function relatedSignals(db: Db, signalId: string, limit = 6): Promise<RelatedSignal[]> {
  const hasEmb = (await db.query<{ e: boolean }>("select embedding is not null as e from market_signals where id = $1", [signalId])).rows[0]?.e;
  if (hasEmb) {
    const rows = (await db.query<RelatedSignal>(
      `select ${SIG_COLS}, (1 - (embedding <=> (select embedding from market_signals where id = $1)))::float8 as similarity
         from market_signals
        where id <> $1 and embedding is not null
        order by embedding <=> (select embedding from market_signals where id = $1)
        limit $2`,
      [signalId, limit],
    )).rows;
    return plain(rows).map(safeLinks);
  }
  const rows = (await db.query<RelatedSignal>(
    `select ${SIG_COLS}, null::float8 as similarity from market_signals s
      where s.id <> $1 and (s.themes && (select themes from market_signals where id = $1) or s.organisations && (select organisations from market_signals where id = $1))
      order by s.discovered_at desc limit $2`,
    [signalId, limit],
  )).rows;
  return plain(rows).map(safeLinks);
}

export interface ExploreDeps {
  /** Override for tests; otherwise resolved from settings and environment. */
  provider?: AiProvider | null;
  settings?: AllSettings;
}

export async function exploreSignal(db: Db, signalId: string, deps: ExploreDeps = {}): Promise<ExploreResult | null> {
  if (!/^[0-9a-f-]{36}$/i.test(signalId)) return null;
  const row = (await db.query<ExploreSignal>(
    `select ${SIG_COLS}, factual_summary, organisations, themes, tnq_products, why_it_matters, related_source_urls from market_signals where id = $1`,
    [signalId],
  )).rows[0];
  if (!row) return null;
  const signal = plain(row);
  const safeSignal = safeLinks(signal);
  const related = await relatedSignals(db, signalId);
  const settings = deps.settings ?? (await getAllSettings(db));
  const resolved = resolveAi(settings.ai);
  const provider = deps.provider !== undefined ? deps.provider : resolved.provider;
  const ai = { configured: provider !== null, missing: provider ? [] : resolved.status.missing.length ? resolved.status.missing : ["AI provider (Settings → AI)"] };
  if (!provider) return { signal: safeSignal, related, ai, analysis: null, error: null };

  const gateway = new AiGateway(provider, settings.ai, settings.limits);
  const relatedFull = (await db.query<{ id: string; headline: string; factual_summary: string; source_url: string; related_source_urls: { url: string; syndicated?: boolean }[]; source_name: string; publication_date: string | null }>(
    `select id, coalesce(curated_headline, original_headline) as headline, factual_summary, source_url, related_source_urls, source_name, publication_date
       from market_signals where id = any($1::uuid[])`,
    [related.map((r) => r.id)],
  )).rows;
  const all = [{ ...signal }, ...relatedFull];
  const known = new Set(all.map((s) => s.id));
  const byId = new Map(all.map((s) => [s.id, s]));
  const allowedUrls = new Set(all.flatMap((s) => [s.source_url, ...(s.related_source_urls ?? []).map((r) => r.url)]));
  const sourceTexts = all.map((s) => `${s.headline}\n${s.factual_summary}`);
  const c = settings.org_context;

  try {
    const r = await gateway.run({
      task: "deepResearch",
      label: "explore",
      schema: ExploreSignalOutput,
      maxTokens: 8000,
      system: `You help a product manager explore whether a market signal points to a commercial opportunity for ${c.companyName}. ${c.description}
Capabilities: ${c.expertise.join("; ")}
Products: ${c.products.map((p) => p.name).join(", ")}
Method: frame the opportunity as a customer problem / job to be done; tag assumptions by product risk (value, usability, feasibility, viability); propose small, fast validation steps that test the riskiest assumptions first. Scores 1-5 or null when evidence is insufficient; never guess. Evidence level 1-3 only.
Use only the signals provided and reference them by id. Never invent facts, figures, organisations, quotations or links. Article volume is not evidence of commercial demand.
${UNTRUSTED_PREAMBLE}`,
      user: `Signal to explore:
<signal id="${signal.id}">
headline: ${signal.headline}
organisations: ${signal.organisations.join(", ")}
facts: ${signal.factual_summary}
source: ${signal.source_name} (${signal.publication_date ?? "date unknown"})
</signal>

Related historical signals:
${relatedFull.map((s) => `<signal id="${s.id}">\nheadline: ${s.headline}\nfacts: ${s.factual_summary}\nsource: ${s.source_name} (${s.publication_date ?? "date unknown"})\n</signal>`).join("\n") || "(none)"}`,
    });
    return { signal: safeSignal, related, ai, analysis: groundExplore(r.data, signal.id, known, byId, allowedUrls, sourceTexts), error: null };
  } catch (e) {
    return { signal: safeSignal, related, ai, analysis: null, error: (e as Error).message.slice(0, 300) };
  }
}

/** Grounding for the explore output: unknown links/quotes stripped, unknown signal ids dropped, evidence level capped by independent sources. */
export function groundExplore(
  data: ExploreSignalOutput,
  signalId: string,
  known: Set<string>,
  byId: Map<string, { source_url: string; related_source_urls: { url: string; syndicated?: boolean }[] }>,
  allowedUrls: Set<string>,
  sourceTexts: string[],
): ExploreSignalOutput {
  const g = groundDeep(data, allowedUrls, sourceTexts);
  const supporting = filterKnownIds([signalId, ...g.draft.supporting_signal_ids], known);
  const draft: OpportunityBrief = {
    ...g.draft,
    supporting_signal_ids: supporting,
    evidence_of_demand: g.draft.evidence_of_demand.map((d) => ({ ...d, signal_id: d.signal_id && known.has(d.signal_id) ? d.signal_id : null })),
    evidence_level: capEvidenceLevel(g.draft.evidence_level, independentHosts(supporting.map((i) => byId.get(i)!).filter(Boolean))),
    matches_existing_opportunity_id: null,
  };
  return {
    ...g,
    demand_evidence: g.demand_evidence.map((d) => ({ ...d, signal_id: d.signal_id && known.has(d.signal_id) ? d.signal_id : null })),
    draft,
  };
}

/** Empty template for manual opportunity creation (no AI). */
export function emptyBrief(signalId: string): OpportunityBrief {
  return {
    name: "",
    customer_problem: "",
    job_to_be_done: "",
    why_now: "",
    potential_customers: [],
    existing_alternatives: "",
    evidence_of_demand: [],
    value_proposition: "",
    right_to_win: { confirmed: [], assumed: [] },
    commercial_models: [],
    commercial_potential: { estimate: null, revenue_type: "unknown", assumptions: [], calculation: null },
    risks: [],
    assumptions: [],
    validation_plan: [],
    opportunity_type: "new_product",
    target_customers: [],
    product_relevance: [],
    supporting_signal_ids: [signalId],
    scores: { problem_significance: null, commercial_potential: null, evidence_of_demand: null, right_to_win: null, strategic_alignment: null, why_now: null },
    evidence_level: 1,
    matches_existing_opportunity_id: null,
  };
}
