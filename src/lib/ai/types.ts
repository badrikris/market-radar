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

export interface Usage {
  inputTokens: number;
  outputTokens: number;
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
