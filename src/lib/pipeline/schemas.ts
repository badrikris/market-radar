import { z } from "zod";

/**
 * Structured output schemas for every agent. Kept deliberately simple (no numeric bounds,
 * nullable instead of optional) so they compile to JSON Schema accepted by all providers;
 * bounds are enforced in code after validation.
 */

const Score = z.number().describe("Integer 1-5");

export const CuratorOutput = z.object({
  relevant: z.boolean().describe("False if the item is outside the coverage scope: STM and scholarly publishing, its horizontal adjacencies, or product management practice. General technology news with no link to research or publishing is not relevant."),
  curated_headline: z.string().nullable().describe("A clearer factual headline only if the original is vague or clickbait; otherwise null."),
  factual_summary: z.string().describe("Two or three sentences. Only facts stated in the source. No interpretation, no adjectives of significance."),
  event_date: z.string().nullable().describe("ISO date of the underlying event if the source states it, else null."),
  category: z.string(),
  content_type: z.enum(["breaking", "news", "research", "strategic", "regulatory", "product", "financial", "community", "opinion"]),
  organisations: z.array(z.string()).describe("Organisations materially involved, canonical names."),
  themes: z.array(z.string()).describe("Theme keys from the provided list, or new short theme names if none fit."),
  technologies: z.array(z.string()),
  value_chain_stages: z.array(z.string()).describe("Keys from the provided list only."),
  tnq_products: z.array(z.string()).describe("Names from the provided product list only."),
  is_adjacent_industry: z.boolean(),
  regulatory_status: z.enum(["not_regulatory", "proposal", "adopted", "in_force"]),
  scores: z.object({ strategic_relevance: Score, business_impact: Score, urgency: Score }),
  what_changed: z.string().describe("Interpretation: what is different from before, in one or two sentences."),
  why_it_matters: z.string().describe("Interpretation: why this matters to TNQ Tech or its customers. Must pass the 'So what?' test. Say 'Unclear' if it does not."),
  potential_implications: z.string(),
  think_further: z.array(z.string()).describe("Three or four open questions that help a product manager reason independently."),
});
export type CuratorOutput = z.infer<typeof CuratorOutput>;

export const MaterialityOutput = z.object({
  material: z.boolean(),
  change_types: z.array(z.enum(["pricing", "customers", "availability", "financial", "regulatory", "capability", "contradiction", "other"])),
  summary: z.string().nullable().describe("One sentence describing only the new information, or null."),
});

export const ResearchOutput = z.object({
  claims: z.array(
    z.object({
      claim: z.string(),
      status: z.enum(["supported", "contradicted", "unverified"]),
      supporting_source_ids: z.array(z.string()),
      quote: z.string().nullable().describe("Exact text copied from a source that supports the claim, or null."),
    }),
  ),
  primary_source_found: z.boolean(),
  contradictions: z.array(z.string()),
  notes: z.string().nullable(),
});

const Confidence = z.enum(["low", "medium", "high"]);

export const AnalystOutput = z.object({
  executive_summary: z.array(
    z.object({
      what_changed: z.string(),
      why_important: z.string(),
      attention: z.string().describe("What to pay attention to next."),
      signal_ids: z.array(z.string()),
    }),
  ),
  insights: z.array(
    z.object({
      title: z.string(),
      explanation: z.string(),
      why_now: z.string(),
      supporting_signal_ids: z.array(z.string()),
      affected_customers: z.string(),
      potential_implications: z.string(),
      framework: z.object({
        what_changed: z.string(),
        evidence: z.string(),
        significance: z.string(),
        who_is_affected: z.string(),
        emerging_customer_problems: z.string(),
        commercial_implications: z.string(),
        uncertainties: z.string(),
        next_investigation: z.string(),
      }),
      evidence_level: z.number().describe("1 hypothesis, 2 emerging signal, 3 supported insight"),
      confidence: Confidence,
      recommended_investigation: z.string(),
      updates_existing_insight_id: z.string().nullable(),
    }),
  ),
  themes: z.array(
    z.object({
      name: z.string(),
      description: z.string(),
      supporting_signal_ids: z.array(z.string()),
      contradicting_signal_ids: z.array(z.string()),
      recent_changes: z.string(),
      commercial_implications: z.string(),
    }),
  ),
  threats: z.array(
    z.object({
      title: z.string(),
      description: z.string(),
      supporting_signal_ids: z.array(z.string()),
      potential_impact: z.string(),
      affected_business_areas: z.array(z.string()),
      evidence_level: z.number(),
      confidence: Confidence,
      recommended_investigation: z.string(),
    }),
  ),
  investigations: z.array(z.object({ action: z.string(), rationale: z.string(), signal_ids: z.array(z.string()) })),
  pm_questions: z.array(z.string()),
});
export type AnalystOutput = z.infer<typeof AnalystOutput>;

export const OpportunityBrief = z.object({
  name: z.string(),
  customer_problem: z.string(),
  job_to_be_done: z.string().describe("When <situation>, <customer> wants to <motivation>, so they can <outcome>."),
  why_now: z.string(),
  potential_customers: z.array(z.object({ segment: z.string(), organisations: z.array(z.string()), buyer_personas: z.array(z.string()) })),
  existing_alternatives: z.string(),
  evidence_of_demand: z.array(z.object({ type: z.enum(["spending", "rfp", "complaint", "workaround", "internal_investment", "competitor_traction", "buying_intent", "other"]), description: z.string(), signal_id: z.string().nullable() })),
  value_proposition: z.string(),
  right_to_win: z.object({ confirmed: z.array(z.string()).describe("Capabilities listed in the organisation context."), assumed: z.array(z.string()).describe("Advantages that are plausible but unconfirmed.") }),
  commercial_models: z.array(z.enum(["saas", "usage", "transaction", "licensing", "api", "data_subscription", "managed_services", "human_in_the_loop", "hybrid"])),
  commercial_potential: z.object({
    estimate: z.string().nullable().describe("Only if credible evidence exists; otherwise null."),
    revenue_type: z.enum(["direct_technology", "services", "mixed", "unknown"]),
    assumptions: z.array(z.string()),
    calculation: z.string().nullable(),
  }),
  risks: z.array(z.object({ type: z.enum(["commercial", "competitive", "regulatory", "technical"]), description: z.string() })),
  assumptions: z.array(z.object({ statement: z.string(), risk: z.enum(["value", "usability", "feasibility", "viability"]), importance: z.enum(["high", "medium", "low"]), evidence: z.enum(["none", "weak", "moderate", "strong"]) })),
  validation_plan: z.array(z.object({ activity: z.string(), tests_assumption: z.string(), success_signal: z.string() })),
  opportunity_type: z.enum(["new_product", "product_extension", "service", "data", "platform", "adjacent_market", "partnership"]),
  target_customers: z.array(z.string()),
  product_relevance: z.array(z.string()),
  supporting_signal_ids: z.array(z.string()),
  scores: z.object({
    problem_significance: z.number().nullable(),
    commercial_potential: z.number().nullable(),
    evidence_of_demand: z.number().nullable(),
    right_to_win: z.number().nullable(),
    strategic_alignment: z.number().nullable(),
    why_now: z.number().nullable(),
  }).describe("1-5 per dimension, or null when evidence is insufficient. Never guess."),
  evidence_level: z.number(),
  matches_existing_opportunity_id: z.string().nullable(),
});
export type OpportunityBrief = z.infer<typeof OpportunityBrief>;

export const ExplorerOutput = z.object({ opportunities: z.array(OpportunityBrief) });

export const CriticOutput = z.object({
  reviews: z.array(
    z.object({
      id: z.string(),
      alternative_interpretations: z.array(z.string()),
      assumptions: z.array(z.string()),
      weak_evidence: z.array(z.string()),
      contradictions: z.array(z.string()),
      unanswered_questions: z.array(z.string()),
      commercial_challenge: z.string().nullable(),
      speculative: z.boolean().describe("True if the item presents speculation as established fact."),
      recommended_evidence_level: z.number(),
      recommended_confidence: Confidence,
    }),
  ),
});
export type CriticOutput = z.infer<typeof CriticOutput>;

export const ExploreSignalOutput = z.object({
  customer_segments: z.array(z.string()),
  problem_hypotheses: z.array(z.string()),
  demand_evidence: z.array(z.object({ description: z.string(), signal_id: z.string().nullable() })),
  assumptions: z.array(z.object({ statement: z.string(), risk: z.enum(["value", "usability", "feasibility", "viability"]) })),
  uncertainties: z.array(z.string()),
  validation_steps: z.array(z.string()),
  draft: OpportunityBrief,
});
export type ExploreSignalOutput = z.infer<typeof ExploreSignalOutput>;
