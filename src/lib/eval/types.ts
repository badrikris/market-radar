import type { Db } from "@/lib/db/types";
import type { AllSettings } from "@/lib/repo/settings";
import type { AiGateway } from "@/lib/ai/gateway";

export type SubjectType = "insight" | "opportunity" | "threat" | "signal" | "feed";
export type Severity = "info" | "warning" | "critical";

export interface Finding {
  subjectType: SubjectType;
  subjectId: string | null;
  check: string;
  severity: Severity;
  score?: number | null;
  message: string;
  details?: Record<string, unknown>;
}

/** What the evaluator needs. The pipeline's RunContext satisfies this structurally. */
export interface EvalContext {
  db: Db;
  settings: AllSettings;
  ai: AiGateway;
  now: Date;
  runId?: string | null;
}

export const JUDGE_DIMENSIONS = ["factual_grounding", "logical_validity", "tnq_relevance", "novelty", "actionability", "specificity"] as const;
export type JudgeDimension = (typeof JUDGE_DIMENSIONS)[number];

export interface FeedMetrics {
  followCoverage: number | null;
  strategicShareTop20: number;
  /** Share of the top 20 that is outside the coverage scope: not STM, not an adjacent market, not product practice. */
  offScopeShareTop20: number;
  mix: { interest: number; strategic: number; adjacent: number; practice: number; serendipity: number };
  targetMix: { interest: number; strategic: number; adjacent: number; practice: number; serendipity: number };
  mixDeviation: number;
  avgPairwiseSimilarity: number;
  redundancy: number;
  medianAgeDays: number | null;
  freshShare7d: number;
  explanationCoverage: number;
  negativeMatchShare: number | null;
  positiveMatchShare: number | null;
  items: number;
}

export interface EvalSummary {
  validity: {
    checked: { insights: number; opportunities: number; threats: number };
    passRate: number | null; // share of items with no critical finding
    cleanRate: number | null; // share of items with no warning or critical finding
    actions: { retracted: number; downgraded: number };
  };
  judge: {
    status: "ok" | "partial" | "skipped";
    reason?: string;
    sampled: number;
    averages: Partial<Record<JudgeDimension, number>>;
  };
  relevance: {
    status: "ok" | "partial" | "skipped";
    reason?: string;
    sampled: number;
    meanAbsError: number | null;
    misScored: number;
  };
  feed: {
    status: "ok" | "skipped";
    reason?: string;
    users: number;
    metrics: Partial<Record<keyof Omit<FeedMetrics, "mix" | "targetMix" | "items">, number | null>> & { mix?: FeedMetrics["mix"]; targetMix?: FeedMetrics["targetMix"] };
    targets: AllSettings["evaluation"]["feedTargets"];
    suppressed: string[];
  };
  hygiene: { missingSourceUrl: number; insecureThumbnails: number; injectionHighRank: number; possibleDuplicates: number; implausibleDates: number };
  counts: Record<Severity, number>;
  aiCalls: number;
}
