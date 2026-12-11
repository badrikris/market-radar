import { MODEL_PRICES, type AiConfig, type Limits } from "@/lib/config/defaults";
import { AnthropicProvider } from "./anthropic";
import { OpenAiProvider } from "./openai";
import { LocalEmbedder, OpenAiEmbedder, VoyageEmbedder } from "./embeddings";
import { AiNotConfiguredError, BudgetExceededError, type AiProvider, type Embedder, type StructuredRequest, type StructuredResult } from "./types";

export interface AiStatus {
  provider: AiConfig["provider"];
  configured: boolean;
  missing: string[];
  embedder: string;
  semanticEmbeddings: boolean;
}

function prices(): typeof MODEL_PRICES {
  try {
    return { ...MODEL_PRICES, ...(process.env.AI_PRICE_OVERRIDES ? JSON.parse(process.env.AI_PRICE_OVERRIDES) : {}) };
  } catch {
    return MODEL_PRICES;
  }
}

export function estimateCost(model: string, inputTokens: number, outputTokens: number) {
  const p = prices()[model] ?? prices().default;
  return (inputTokens * p.input + outputTokens * p.output) / 1_000_000;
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

  canSpend(estimatedTokens = 4000): boolean {
    return (
      this.available &&
      this.totalTokens + estimatedTokens <= this.limits.maxTokensPerRun &&
      this.costUsd < this.limits.maxCostUsdPerRun
    );
  }

  async run<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    if (!this.provider) throw new AiNotConfiguredError();
    if (!this.canSpend()) throw new BudgetExceededError(`Run AI budget reached (${this.totalTokens} tokens, $${this.costUsd.toFixed(2)})`);
    const model = this.config.models[req.task];
    const r = await this.provider.generate(req, model);
    this.calls++;
    this.inputTokens += r.usage.inputTokens;
    this.outputTokens += r.usage.outputTokens;
    this.costUsd += estimateCost(model, r.usage.inputTokens, r.usage.outputTokens);
    return r;
  }
}
