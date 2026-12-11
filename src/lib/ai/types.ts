import type { z } from "zod";

export type ModelTask = "classification" | "summarisation" | "deepResearch" | "synthesis";

export interface StructuredRequest<T> {
  task: ModelTask;
  system: string;
  user: string;
  schema: z.ZodType<T>;
  maxTokens?: number;
  /** Used in logs and the agent_steps audit trail. */
  label: string;
}

/** Token counts as reported by the provider's response. */
export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
}

export interface StructuredResult<T> {
  data: T;
  model: string;
  usage: Usage;
}

export interface AiProvider {
  readonly name: "anthropic" | "openai" | "fake";
  generate<T>(req: StructuredRequest<T>, model: string): Promise<StructuredResult<T>>;
}

export interface Embedder {
  readonly name: string;
  readonly semantic: boolean; // false for the local lexical fallback
  embed(texts: string[]): Promise<number[][]>;
}

export class AiNotConfiguredError extends Error {
  constructor(message = "AI provider is not configured") {
    super(message);
    this.name = "AiNotConfiguredError";
  }
}

export class BudgetExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BudgetExceededError";
  }
}

export class AiRefusalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiRefusalError";
  }
}

/** Attaches the provider-reported usage to an error thrown after a billed call (refusal, truncation, schema failure). */
export function withUsage(e: unknown, usage: Usage): unknown {
  if (e && typeof e === "object") (e as { usage?: Usage }).usage = usage;
  return e;
}

export function usageOf(e: unknown): Usage | null {
  const u = e && typeof e === "object" ? (e as { usage?: Usage }).usage : undefined;
  return u && typeof u.inputTokens === "number" ? u : null;
}
