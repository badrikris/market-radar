import { z } from "zod";
import { checkUrlSyntax } from "@/lib/security/url-safety";
import { WEIGHT_TOLERANCE, weightSum } from "./weights";
export { WEIGHT_TOLERANCE, weightSum, normaliseWeights } from "./weights";
import {
  FeedMixSchema, OpportunityWeightsSchema, RankingWeightsSchema, ScheduleSchema, SETTING_SCHEMAS, SignalWeightsSchema, type SettingKey,
} from "@/lib/config/defaults";

/**
 * Validation shared by the settings and administration APIs. Pure (no database, no server-only),
 * so it is unit-tested directly and can be reused by scripts.
 */

export { safeNext } from "./redirect";

// ───────────────────────── Auth ─────────────────────────

export const LoginInput = z.object({ email: z.string().trim().min(3).max(200), password: z.string().min(1).max(200) });
export const RegisterInput = z.object({
  email: z.string().trim().min(3).max(200),
  name: z.string().trim().min(1, "Enter your name").max(120),
  password: z.string().min(12, "Use at least 12 characters.").max(200),
});

// ───────────────────────── Personal preferences ─────────────────────────

export const FOLLOW_KINDS = ["organisation", "theme", "technology", "product"] as const;
export const FollowInput = z.object({ kind: z.enum(FOLLOW_KINDS), value: z.string().trim().min(1).max(200), on: z.boolean() });
export const BlockSourceInput = z.object({ source: z.string().trim().min(1).max(200), on: z.boolean() });

export const PreferencesInput = z
  .object({
    archiveMode: z.enum(["on_open", "on_mark_read", "on_confirm"]),
    explorationLevel: z.number().min(0).max(1),
    compactMode: z.boolean(),
    notifications: z.object({ briefing: z.boolean(), material_updates: z.boolean() }).partial(),
    assignedProducts: z.array(z.string().trim().min(1).max(120)).max(20),
  })
  .partial()
  .strict();
export type PreferencesPatch = z.infer<typeof PreferencesInput>;

// ───────────────────────── Administrator entities ─────────────────────────

const ORG_TYPES = ["publisher", "competitor", "technology_provider", "startup", "partner", "infrastructure", "society", "regulator", "other"] as const;
export const ORGANISATION_TYPES = ORG_TYPES;

/** Optional http(s) URL that passes the SSRF syntax checks. Empty string means "none". */
const optionalUrl = (httpsOnly: boolean) =>
  z
    .union([z.string().trim().max(500), z.null()])
    .optional()
    .transform((v, ctx) => {
      if (v == null || v === "") return null;
      const c = checkUrlSyntax(v);
      if (!c.ok) {
        ctx.addIssue({ code: "custom", message: `Invalid URL: ${c.reason}` });
        return z.NEVER;
      }
      if (httpsOnly && c.url.protocol !== "https:") {
        ctx.addIssue({ code: "custom", message: "Use an https:// URL" });
        return z.NEVER;
      }
      return c.url.toString();
    });

const requiredUrl = z
  .string()
  .trim()
  .min(1)
  .max(1000)
  .transform((v, ctx) => {
    const c = checkUrlSyntax(v);
    if (!c.ok) {
      ctx.addIssue({ code: "custom", message: `Invalid URL: ${c.reason}` });
      return z.NEVER;
    }
    return c.url.toString();
  });

export const OrganisationInput = z.object({
  name: z.string().trim().min(1).max(160),
  aliases: z.array(z.string().trim().min(1).max(160)).max(40).default([]),
  orgType: z.enum(ORG_TYPES).default("other"),
  website: optionalUrl(false),
  logoUrl: optionalUrl(true),
  strategicImportance: z.number().int().min(1).max(5).default(3),
  onWatchlist: z.boolean().default(true),
  notes: z.string().max(2000).nullable().optional(),
});
export const OrganisationPatch = OrganisationInput.partial().extend({ approve: z.boolean().optional() });

export const SOURCE_CATEGORIES = ["primary", "publishing", "technology", "startup", "community", "regulatory", "research", "adjacent", "product_management"] as const;
export const SOURCE_RELIABILITY = ["high", "medium", "low", "community"] as const;
export const SourceInput = z.object({
  name: z.string().trim().min(1).max(160),
  kind: z.enum(["rss", "web"]).default("rss"),
  url: requiredUrl,
  homepage: optionalUrl(false),
  category: z.enum(SOURCE_CATEGORIES).default("publishing"),
  reliability: z.enum(SOURCE_RELIABILITY).default("medium"),
  active: z.boolean().default(true),
  fetchIntervalMinutes: z.number().int().min(30).max(10_080).default(360),
});
export const SourcePatch = SourceInput.partial().extend({ approve: z.boolean().optional(), resetFailures: z.boolean().optional() });

export const WatchlistInput = z.object({ kind: z.enum(["technology", "keyword", "theme"]), value: z.string().trim().min(2).max(160), active: z.boolean().default(true) });
export const WatchlistPatch = z.object({ value: z.string().trim().min(2).max(160).optional(), active: z.boolean().optional() });

export const RoleInput = z.object({ role: z.enum(["admin", "user"]) });

/** The last administrator can never be demoted (or the deployment would be unmanageable). */
export function roleChangeProblem(currentRole: "admin" | "user", newRole: "admin" | "user", adminCount: number): string | null {
  if (currentRole === "admin" && newRole === "user" && adminCount <= 1) return "At least one administrator is required. Promote another user first.";
  return null;
}

// ───────────────────────── Settings ─────────────────────────

const weights = <S extends z.ZodObject<Record<string, z.ZodNumber>>>(schema: S) =>
  schema
    .refine((w) => Object.values(w as Record<string, number>).every((v) => v >= 0 && v <= 1), { message: "Each weight must be between 0 and 1" })
    .refine((w) => Math.abs(weightSum(w as Record<string, number>) - 1) <= WEIGHT_TOLERANCE, { message: "Weights must sum to 1 (use Normalise)" });

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const schedule = ScheduleSchema.superRefine((s, ctx) => {
  if (!isValidTimeZone(s.timezone)) ctx.addIssue({ code: "custom", path: ["timezone"], message: "Unknown time zone" });
  for (const r of s.runs) {
    const [h, m] = r.time.split(":").map(Number);
    if (h > 23 || m > 59) ctx.addIssue({ code: "custom", path: ["runs"], message: `Invalid time ${r.time}` });
  }
  const kinds = s.runs.map((r) => r.kind);
  if (new Set(kinds).size !== kinds.length) ctx.addIssue({ code: "custom", path: ["runs"], message: "Each run kind (morning, evening) may appear once" });
});

/** Admin-editable settings with stricter validation than storage. Every write still goes through setSetting. */
export const ADMIN_SETTING_SCHEMAS = {
  ...SETTING_SCHEMAS,
  schedule,
  signal_weights: weights(SignalWeightsSchema),
  opportunity_weights: weights(OpportunityWeightsSchema),
  ranking_weights: weights(RankingWeightsSchema),
  feed_mix: weights(FeedMixSchema),
} as const satisfies Record<SettingKey, z.ZodType>;

export function isSettingKey(k: string): k is SettingKey {
  return Object.prototype.hasOwnProperty.call(SETTING_SCHEMAS, k);
}

export function validateAdminSetting(key: SettingKey, value: unknown): { ok: true; value: unknown } | { ok: false; issues: string[] } {
  const r = (ADMIN_SETTING_SCHEMAS[key] as z.ZodType).safeParse(value);
  if (r.success) return { ok: true, value: r.data };
  return { ok: false, issues: r.error.issues.slice(0, 8).map((i) => `${i.path.join(".") || key}: ${i.message}`) };
}

// ───────────────────────── Environment (names only) ─────────────────────────

export interface EnvVarStatus {
  name: string;
  present: boolean;
  purpose: string;
}

/** Environment variables the administrator may need. Returns presence only, never values. */
export const ENV_VARS: { name: string; group: "ai" | "search" | "runtime" | "telegram"; purpose: string }[] = [
  { name: "ANTHROPIC_API_KEY", group: "ai", purpose: "Anthropic models (provider = anthropic)" },
  { name: "OPENAI_API_KEY", group: "ai", purpose: "OpenAI models or OpenAI embeddings" },
  { name: "OPENAI_BASE_URL", group: "ai", purpose: "Optional OpenAI-compatible endpoint" },
  { name: "VOYAGE_API_KEY", group: "ai", purpose: "Voyage embeddings" },
  { name: "AI_PRICE_OVERRIDES", group: "ai", purpose: "Optional JSON price table for cost estimates" },
  { name: "TAVILY_API_KEY", group: "search", purpose: "Tavily web search (provider = tavily)" },
  { name: "BRAVE_SEARCH_API_KEY", group: "search", purpose: "Brave web search (provider = brave)" },
  { name: "DATABASE_URL", group: "runtime", purpose: "Postgres connection (embedded database when absent)" },
  { name: "CRON_SECRET", group: "runtime", purpose: "Bearer secret for /api/cron" },
  { name: "SCHEDULER_MODE", group: "runtime", purpose: "embedded | worker | cron" },
  { name: "PIPELINE_RUNNER", group: "runtime", purpose: "Where Run now runs: inline (default) | github" },
  { name: "GITHUB_DISPATCH_TOKEN", group: "runtime", purpose: "Token that starts the GitHub Actions pipeline run (PIPELINE_RUNNER=github)" },
  { name: "GITHUB_REPOSITORY", group: "runtime", purpose: "owner/name of the repository with the pipeline workflow" },
  { name: "ALLOWED_EMAIL_DOMAINS", group: "runtime", purpose: "Restrict registration to these domains" },
  { name: "ADMIN_EMAILS", group: "runtime", purpose: "Accounts that become administrators" },
  { name: "TELEGRAM_BOT_TOKEN", group: "telegram", purpose: "Bot token from @BotFather" },
  { name: "TELEGRAM_CHAT_ID", group: "telegram", purpose: "Chat that receives highlights" },
  { name: "APP_BASE_URL", group: "telegram", purpose: "Optional public app URL, for the briefing link" },
];

export function envPresence(group: "ai" | "search" | "runtime" | "telegram", env: NodeJS.ProcessEnv = process.env): EnvVarStatus[] {
  return ENV_VARS.filter((v) => v.group === group).map((v) => ({ name: v.name, present: !!env[v.name]?.trim(), purpose: v.purpose }));
}
export const ForgotPasswordInput = z.object({ email: z.string().trim().min(3).max(200) });
export const ResetPasswordInput = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(12, "Use at least 12 characters.").max(200),
});
