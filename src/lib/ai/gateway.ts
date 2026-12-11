import { MODEL_PRICES, type AiConfig, type Limits, type ModelPrice } from "@/lib/config/defaults";
import { AnthropicProvider } from "./anthropic";
import { OpenAiProvider } from "./openai";
import { LocalEmbedder, OpenAiEmbedder, VoyageEmbedder } from "./embeddings";
import { AiNotConfiguredError, BudgetExceededError, usageOf, type AiProvider, type Embedder, type ModelTask, type StructuredRequest, type StructuredResult, type Usage } from "./types";

export interface AiStatus {
  provider: AiConfig["provider"];
  configured: boolean;
  missing: string[];
  embedder: string;
  semanticEmbeddings: boolean;
}

export function priceTable(env: NodeJS.ProcessEnv = process.env): Record<string, ModelPrice> {
  try {
    return { ...MODEL_PRICES, ...(env.AI_PRICE_OVERRIDES ? JSON.parse(env.AI_PRICE_OVERRIDES) : {}) };
  } catch {
    return MODEL_PRICES;
  }
}

export function priceFor(model: string, table = priceTable()): ModelPrice & { known: boolean } {
  const p = table[model];
  return p ? { ...p, known: true } : { ...(table.default ?? MODEL_PRICES.default), known: false };
}

/** Estimated USD for one call from provider-reported token counts and the price table. */
export function estimateCost(model: string, inputTokens: number, outputTokens: number, cache: { read?: number; write?: number } = {}) {
  const p = priceFor(model);
  const cacheRead = p.cacheRead ?? p.input * 0.1;
  const cacheWrite = p.cacheWrite ?? p.input * 1.25;
  return (inputTokens * p.input + outputTokens * p.output + (cache.read ?? 0) * cacheRead + (cache.write ?? 0) * cacheWrite) / 1_000_000;
}

/** One metered AI call, passed to the gateway's usage recorder. */
export interface AiUsageRecord {
  task: ModelTask;
  model: string;
  label: string;
  usage: Usage;
  costUsd: number;
  ok: boolean;
}

/** Resolves provider + embedder from settings and environment. Secrets only come from env, never from the database or the browser. */
export function resolveAi(config: AiConfig, env: NodeJS.ProcessEnv = process.env): { provider: AiProvider | null; embedder: Embedder; status: AiStatus } {
  const missing: string[] = [];
  let provider: AiProvider | null = null;
  if (config.provider === "anthropic") {
    if (env.ANTHROPIC_API_KEY) provider = new AnthropicProvider(env.ANTHROPIC_API_KEY);
    else missing.push("ANTHROPIC_API_KEY");
  } else if (config.provider === "openai") {
    if (env.OPENAI_API_KEY) provider = new OpenAiProvider(env.OPENAI_API_KEY, env.OPENAI_BASE_URL);
    else missing.push("OPENAI_API_KEY");
  }
  let embedder: Embedder = new LocalEmbedder();
  if (config.embeddingProvider === "openai") {
    if (env.OPENAI_API_KEY) embedder = new OpenAiEmbedder(env.OPENAI_API_KEY, config.embeddingModel, env.OPENAI_BASE_URL);
    else missing.push("OPENAI_API_KEY (embeddings)");
  } else if (config.embeddingProvider === "voyage") {
    if (env.VOYAGE_API_KEY) embedder = new VoyageEmbedder(env.VOYAGE_API_KEY, config.embeddingModel);
    else missing.push("VOYAGE_API_KEY");
  }
  return {
    provider,
    embedder,
    status: { provider: config.provider, configured: provider !== null, missing, embedder: embedder.name, semanticEmbeddings: embedder.semantic },
  };
}

/** Wraps a provider with model routing, usage accounting and per-run budget enforcement. */
export class AiGateway {
  inputTokens = 0;
  outputTokens = 0;
  costUsd = 0;
  calls = 0;

  /**
   * Share of the run budget held back for the synthesis stage while items are being processed, so a large scan
   * cannot use up the whole budget before the briefing is written. The runner sets it to 0 before synthesis.
   */
  reserveShare = 0;
  /** Calls refused because of the budget or the reserve. */
  denied = 0;

  /** Called after every billed call, including ones that failed after the provider charged for them. */
  onUsage?: (r: AiUsageRecord) => Promise<void> | void;

  constructor(
    readonly provider: AiProvider | null,
    private config: AiConfig,
    private limits: Pick<Limits, "maxTokensPerRun" | "maxCostUsdPerRun">,
  ) {}

  get available() {
    return this.provider !== null;
  }

  get totalTokens() {
    return this.inputTokens + this.outputTokens;
  }

  get costLimitUsd() {
    return this.limits.maxCostUsdPerRun;
  }

  canSpend(estimatedTokens = 4000): boolean {
    const share = 1 - Math.min(0.9, Math.max(0, this.reserveShare));
    const ok =
      this.available &&
      this.totalTokens + estimatedTokens <= this.limits.maxTokensPerRun * share &&
      this.costUsd < this.limits.maxCostUsdPerRun * share;
    if (!ok && this.available) this.denied++;
    return ok;
  }

  async run<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    if (!this.provider) throw new AiNotConfiguredError();
    if (!this.canSpend()) throw new BudgetExceededError(`Run AI budget reached (${this.totalTokens} tokens, $${this.costUsd.toFixed(2)})`);
    const model = this.config.models[req.task];
    // Hard cost limit: refuse a call whose worst case (full max_tokens output) would take the run over it.
    const worst = this.worstCaseCost(req, model);
    if (this.costUsd + worst > this.limits.maxCostUsdPerRun) {
      this.denied++;
      throw new BudgetExceededError(`Run AI cost limit: ${req.label} could cost up to $${worst.toFixed(2)} and $${this.costUsd.toFixed(2)} of $${this.limits.maxCostUsdPerRun.toFixed(2)} is used`);
    }
    let r: StructuredResult<T>;
    try {
      r = await this.provider.generate(req, model);
    } catch (e) {
      const usage = usageOf(e);
      if (usage) await this.account(req, model, usage, false);
      throw e;
    }
    await this.account(req, model, r.usage, true);
    return r;
  }

  /** Upper bound for one call: input estimated from prompt length (about 3.5 characters per token), output at max_tokens. */
  worstCaseCost(req: Pick<StructuredRequest<unknown>, "system" | "user" | "maxTokens">, model: string) {
    const inputTokens = Math.ceil((req.system.length + req.user.length) / 3.5);
    return estimateCost(model, inputTokens, req.maxTokens ?? 8000);
  }

  private async account(req: StructuredRequest<unknown>, model: string, usage: Usage, ok: boolean) {
    this.calls++;
    this.inputTokens += usage.inputTokens + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0);
    this.outputTokens += usage.outputTokens;
    const costUsd = estimateCost(model, usage.inputTokens, usage.outputTokens, { read: usage.cacheReadTokens, write: usage.cacheWriteTokens });
    this.costUsd += costUsd;
    try {
      await this.onUsage?.({ task: req.task, model, label: req.label, usage, costUsd, ok });
    } catch (e) {
      // Usage logging never fails the call.
      console.error("[ai] usage record failed:", (e as Error).message);
    }
  }
}
