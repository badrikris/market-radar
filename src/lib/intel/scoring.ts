/** Intelligence scoring (section 20). All dimensions use a 1–5 scale; results normalise to 0–100. */

export interface SignalDims {
  strategicRelevance: number;
  businessImpact: number;
  novelty: number;
  evidenceStrength: number;
  urgency: number;
}

export type SignalWeights = Record<keyof SignalDims, number>;

const norm = (s: number) => (Math.min(5, Math.max(1, s)) - 1) / 4;

export function scoreSignal(d: SignalDims, w: SignalWeights): number {
  const total = Object.values(w).reduce((a, b) => a + b, 0) || 1;
  const sum = (Object.keys(w) as (keyof SignalDims)[]).reduce((acc, k) => acc + w[k] * norm(d[k]), 0);
  return Math.round((sum / total) * 10000) / 100;
}

export interface OpportunityDims {
  problemSignificance: number | null;
  commercialPotential: number | null;
  evidenceOfDemand: number | null;
  rightToWin: number | null;
  strategicAlignment: number | null;
  whyNow: number | null;
}
export type OpportunityWeights = Record<keyof OpportunityDims, number>;

/**
 * Unknown dimensions are not imputed. The score is computed over known dimensions only and
 * reported together with evidence coverage (share of total weight that is known).
 * Below 50% coverage the score is withheld (null) because it would mostly reflect missing data.
 */
export function scoreOpportunity(d: OpportunityDims, w: OpportunityWeights): { score: number | null; coverage: number } {
  const keys = Object.keys(w) as (keyof OpportunityDims)[];
  const total = keys.reduce((a, k) => a + w[k], 0) || 1;
  let knownW = 0, sum = 0;
  for (const k of keys) {
    const v = d[k];
    if (v == null) continue;
    knownW += w[k];
    sum += w[k] * norm(v);
  }
  const coverage = Math.round((knownW / total) * 1000) / 1000;
  if (coverage < 0.5 || knownW === 0) return { score: null, coverage };
  return { score: Math.round((sum / knownW) * 10000) / 100, coverage };
}

export const EVIDENCE_LEVELS = {
  1: { name: "Hypothesis", description: "A plausible interpretation with limited supporting evidence." },
  2: { name: "Emerging signal", description: "Some credible evidence exists, but substantial uncertainty remains." },
  3: { name: "Supported insight", description: "Multiple credible, relevant sources support the conclusion." },
  4: { name: "Validated opportunity", description: "Direct customer or commercial validation recorded and reviewed by an authorised human." },
} as const;

/** The agent may assign levels 1–3 only. */
export function clampAgentEvidenceLevel(level: number): 1 | 2 | 3 {
  return Math.min(3, Math.max(1, Math.round(level))) as 1 | 2 | 3;
}
