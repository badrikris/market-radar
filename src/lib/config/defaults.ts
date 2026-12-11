import { z } from "zod";

/** Every setting stored in app_settings, with its schema and default. Admin-only unless noted. */

export const OrgContextSchema = z.object({
  companyName: z.string(),
  description: z.string(),
  expertise: z.array(z.string()),
  products: z.array(z.object({ name: z.string(), description: z.string(), keywords: z.array(z.string()) })),
  strategicGoals: z.array(z.string()),
});
export type OrgContext = z.infer<typeof OrgContextSchema>;

export const ScheduleSchema = z.object({
  enabled: z.boolean(),
  timezone: z.string(),
  runs: z.array(z.object({ kind: z.enum(["morning", "evening"]), time: z.string().regex(/^\d{2}:\d{2}$/) })).min(1),
  initialLookbackDays: z.number().int().min(1).max(90),
  graceHours: z.number().min(0).max(12),
  maxAttempts: z.number().int().min(1).max(5),
  runTimeoutMinutes: z.number().int().min(5).max(240),
});
export type Schedule = z.infer<typeof ScheduleSchema>;

export const SignalWeightsSchema = z.object({
  strategicRelevance: z.number(), businessImpact: z.number(), novelty: z.number(), evidenceStrength: z.number(), urgency: z.number(),
});
export const OpportunityWeightsSchema = z.object({
  problemSignificance: z.number(), commercialPotential: z.number(), evidenceOfDemand: z.number(),
  rightToWin: z.number(), strategicAlignment: z.number(), whyNow: z.number(),
});
export const RankingWeightsSchema = z.object({
  personal: z.number(), strategic: z.number(), recency: z.number(), impact: z.number(), novelty: z.number(), reliability: z.number(),
});
/** `practice` is product management practice content. Stored mixes from before it existed read it from the defaults. */
export const FeedMixSchema = z.object({ interest: z.number(), strategic: z.number(), adjacent: z.number(), practice: z.number(), serendipity: z.number() });

export const LimitsSchema = z.object({
  maxSearchCallsPerRun: z.number().int().min(0),
  maxDocumentsPerRun: z.number().int().min(1),
  maxDeepResearchPerRun: z.number().int().min(0),
  maxTokensPerRun: z.number().int().min(0),
  maxCostUsdPerRun: z.number().min(0),
  fetchTimeoutMs: z.number().int().min(1000),
  perHostDelayMs: z.number().int().min(0),
  minRelevanceForFeed: z.number().min(0).max(100),
});
export type Limits = z.infer<typeof LimitsSchema>;

export const AiConfigSchema = z.object({
  provider: z.enum(["anthropic", "openai", "none"]),
  models: z.object({ classification: z.string(), summarisation: z.string(), deepResearch: z.string(), synthesis: z.string() }),
  embeddingProvider: z.enum(["openai", "voyage", "local"]),
  embeddingModel: z.string(),
});
export type AiConfig = z.infer<typeof AiConfigSchema>;

export const SearchConfigSchema = z.object({
  provider: z.enum(["tavily", "brave", "none"]),
  queriesPerOrganisation: z.number().int().min(0).max(5),
});

export const NotificationDefaultsSchema = z.object({ emailBriefing: z.boolean() });

/** Telegram highlights after each run. Credentials are environment variables (TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID), never settings. */
export const TelegramSchema = z.object({
  enabled: z.boolean(),
  /** Up to this many top signals per briefing (5-10). Fewer are sent when fewer exist; nothing is padded. */
  maxHighlights: z.number().int().min(5).max(10),
  /** Send a short "no new developments" note when a run has no highlights. */
  sendWhenEmpty: z.boolean(),
});
export type TelegramConfig = z.infer<typeof TelegramSchema>;

/** Agent 8 (Evaluator): audits insights, opportunities, threats and the feed after each run. */
export const BillingSchema = z.object({
  /** USD per web search call, by provider. Tavily basic search = 1 credit (USD 0.008 pay-as-you-go); Brave = USD 5 per 1,000. */
  searchPriceUsd: z.object({ tavily: z.number().min(0), brave: z.number().min(0) }),
  /** Month-to-date budget for AI and search together. 0 = no monthly budget. AI stages stop when it is reached. */
  monthlyBudgetUsd: z.number().min(0),
});
export type BillingConfig = z.infer<typeof BillingSchema>;

export const EvaluationSchema = z.object({
  enabled: z.boolean(),
  /** Insights/opportunities/threats sent to the LLM judge per evaluation (0 disables the judge). */
  sampleSize: z.number().int().min(0).max(50),
  /** Signals sent to the relevance spot-check per evaluation (0 disables it). */
  signalSampleSize: z.number().int().min(0).max(100),
  judgeModelTask: z.enum(["classification", "summarisation", "deepResearch", "synthesis"]),
  /** Judge scores (1-5) below `warning` are flagged; grounding/logic scores at or below `critical` are critical. */
  minScoreToFlag: z.object({ warning: z.number().min(1).max(5), critical: z.number().min(1).max(5) }),
  /** |judge relevance - stored relevance_score| at or above this marks a possibly mis-scored signal. */
  relevanceMisScoreDelta: z.number().min(1).max(4),
  feedTargets: z.object({
    minStrategicShareTop20: z.number().min(0).max(1),
    /** Most of the top 20 that may sit outside the coverage scope (general technology and the like). */
    maxOffScopeShareTop20: z.number().min(0).max(1).default(0.1),
    maxAvgSimilarity: z.number().min(0).max(1),
    maxRedundancy: z.number().min(0).max(1),
    maxMixDeviation: z.number().min(0).max(1),
    maxNegativeMatchShare: z.number().min(0).max(1),
    minExplanationCoverage: z.number().min(0).max(1),
  }),
});
export type EvaluationConfig = z.infer<typeof EvaluationSchema>;

export const DEFAULT_ORG_CONTEXT: OrgContext = {
  companyName: "TNQ Tech",
  description:
    "Technology and content services company serving STM (scientific, technical and medical) and scholarly publishers. Seeks technology-led growth, direct technology revenue and diversification, across the STM publishing value chain and adjacent content and information markets.",
  expertise: [
    "Manuscript processing", "Copyediting and editorial workflows", "Author proofing", "Typesetting and page composition",
    "XML processing and structured content", "Scientific graphics", "Research integrity", "Publishing workflow automation",
    "Artificial intelligence", "Production intelligence and analytics", "Content quality assurance",
    "Publisher-facing technology platforms", "Human-in-the-loop services", "Scholarly publishing domain expertise",
  ],
  // Descriptions are inferred from product names. Administrators should replace them with authoritative descriptions.
  products: [
    { name: "Proof Central", description: "Author and editor proofing platform (description to be confirmed by admin).", keywords: ["proofing", "proofs", "author proof", "corrections"] },
    { name: "Page Central", description: "Typesetting and page composition (description to be confirmed by admin).", keywords: ["typesetting", "composition", "pagination", "layout", "pdf"] },
    { name: "Edit Central", description: "Copyediting and editorial workflow (description to be confirmed by admin).", keywords: ["copyedit", "copy-edit", "language editing", "editing"] },
    { name: "Graphics Central", description: "Scientific graphics and figure processing (description to be confirmed by admin).", keywords: ["figure", "graphics", "image", "illustration"] },
    { name: "Publisher Central", description: "Publisher-facing production platform (description to be confirmed by admin).", keywords: ["production tracking", "publisher platform", "production workflow"] },
    { name: "Editorial Central", description: "Editorial office and peer review workflow (description to be confirmed by admin).", keywords: ["peer review", "submission", "editorial office", "reviewer"] },
    { name: "Integrity Central", description: "Research integrity screening (description to be confirmed by admin).", keywords: ["integrity", "paper mill", "plagiarism", "image manipulation", "retraction"] },
    { name: "Language Central", description: "Language services (description to be confirmed by admin).", keywords: ["language", "translation", "grammar", "readability"] },
    { name: "MLiFlow", description: "Description not provided. Admin to configure.", keywords: [] },
    { name: "ACE", description: "Description not provided. Admin to configure.", keywords: [] },
    { name: "Nimble", description: "Description not provided. Admin to configure.", keywords: [] },
  ],
  strategicGoals: ["Technology-led growth", "Direct technology revenue", "Diversification beyond existing products and services"],
};

export const DEFAULT_SETTINGS = {
  org_context: DEFAULT_ORG_CONTEXT,
  // Runs are button-triggered (Run now) by default. Administrators can turn on automatic runs in Settings.
  schedule: {
    enabled: false,
    timezone: "Asia/Kolkata",
    runs: [{ kind: "morning", time: "07:00" }, { kind: "evening", time: "18:00" }],
    initialLookbackDays: 30,
    graceHours: 6,
    maxAttempts: 3,
    runTimeoutMinutes: 60,
  } satisfies Schedule,
  // Strategic relevance to STM leads, so on-topic items outrank high-impact news from outside the market.
  signal_weights: { strategicRelevance: 0.35, businessImpact: 0.25, novelty: 0.1, evidenceStrength: 0.2, urgency: 0.1 },
  opportunity_weights: { problemSignificance: 0.2, commercialPotential: 0.25, evidenceOfDemand: 0.2, rightToWin: 0.15, strategicAlignment: 0.1, whyNow: 0.1 },
  ranking_weights: { personal: 0.25, strategic: 0.3, recency: 0.15, impact: 0.1, novelty: 0.1, reliability: 0.1 },
  // Mostly STM. Adjacent markets and product management practice get a steady share; little pure serendipity.
  feed_mix: { interest: 0.5, strategic: 0.25, adjacent: 0.1, practice: 0.12, serendipity: 0.03 },
  limits: {
    maxSearchCallsPerRun: 40,
    maxDocumentsPerRun: 300,
    maxDeepResearchPerRun: 10,
    maxTokensPerRun: 2_000_000,
    maxCostUsdPerRun: 0.5,
    fetchTimeoutMs: 15_000,
    perHostDelayMs: 1_000,
    minRelevanceForFeed: 30,
  } satisfies Limits,
  ai: {
    provider: "anthropic",
    models: {
      classification: "claude-haiku-5-5",
      summarisation: "claude-haiku-5-5",
      deepResearch: "claude-sonnet-5-5",
      synthesis: "claude-opus-5-5",
    },
    embeddingProvider: "local",
    embeddingModel: "text-embedding-3-small",
  } satisfies AiConfig,
  search: { provider: "tavily", queriesPerOrganisation: 1 },
  notifications: { emailBriefing: false },
  telegram: { enabled: true, maxHighlights: 10, sendWhenEmpty: false } satisfies TelegramConfig,
  billing: { searchPriceUsd: { tavily: 0.008, brave: 0.005 }, monthlyBudgetUsd: 0 } satisfies BillingConfig,
  evaluation: {
    enabled: true,
    sampleSize: 6,
    signalSampleSize: 12,
    judgeModelTask: "deepResearch",
    minScoreToFlag: { warning: 3, critical: 1 },
    relevanceMisScoreDelta: 2,
    feedTargets: {
      minStrategicShareTop20: 0.2,
      maxOffScopeShareTop20: 0.1,
      maxAvgSimilarity: 0.45,
      maxRedundancy: 0.1,
      maxMixDeviation: 0.2,
      maxNegativeMatchShare: 0.1,
      minExplanationCoverage: 0.9,
    },
  } satisfies EvaluationConfig,
} as const;

export const SETTING_SCHEMAS = {
  org_context: OrgContextSchema,
  schedule: ScheduleSchema,
  signal_weights: SignalWeightsSchema,
  opportunity_weights: OpportunityWeightsSchema,
  ranking_weights: RankingWeightsSchema,
  feed_mix: FeedMixSchema,
  limits: LimitsSchema,
  ai: AiConfigSchema,
  search: SearchConfigSchema,
  notifications: NotificationDefaultsSchema,
  telegram: TelegramSchema,
  evaluation: EvaluationSchema,
  billing: BillingSchema,
} as const;

export type SettingKey = keyof typeof SETTING_SCHEMAS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTING_SCHEMAS)[K]>;

/**
 * List prices (USD per million tokens, Dec 2026) used for cost estimates and run budgets. Override with AI_PRICE_OVERRIDES (JSON),
 * for example {"claude-sonnet-5-5":{"input":2,"output":10}}. cacheRead / cacheWrite default to 0.1x / 1.25x the input price.
 */
export interface ModelPrice { input: number; output: number; cacheRead?: number; cacheWrite?: number }
export const MODEL_PRICES: Record<string, ModelPrice> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "gpt-4.1-mini": { input: 0.4, output: 1.6 },
  "gpt-4.1": { input: 2, output: 8 },
  default: { input: 3, output: 15 },
};
