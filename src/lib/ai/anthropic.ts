import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { AiProvider, StructuredRequest, StructuredResult } from "./types";
import { AiRefusalError, withUsage } from "./types";

/** Effort per task: routine classification runs cheaply; synthesis gets more reasoning. */
const EFFORT: Record<StructuredRequest<unknown>["task"], "low" | "medium" | "high"> = {
  classification: "low",
  summarisation: "low",
  deepResearch: "medium",
  synthesis: "high",
};

export class AnthropicProvider implements AiProvider {
  readonly name = "anthropic" as const;
  private client: Anthropic;

  constructor(apiKey: string) {
    this.client = new Anthropic({ apiKey, maxRetries: 3, timeout: 5 * 60_000 });
  }

  async generate<T>(req: StructuredRequest<T>, model: string): Promise<StructuredResult<T>> {
    const response = await this.client.messages.parse({
      model,
      max_tokens: req.maxTokens ?? 8000,
      system: req.system,
      messages: [{ role: "user", content: req.user }],
      output_config: { format: zodOutputFormat(req.schema as never), effort: EFFORT[req.task] },
    });
    const usage = {
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      cacheReadTokens: response.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: response.usage.cache_creation_input_tokens ?? 0,
    };
    // Failed calls are still billed: errors carry the usage so the gateway can record it.
    try {
      if (response.stop_reason === "refusal") throw new AiRefusalError(`Model declined request: ${req.label}`);
      if (response.stop_reason === "max_tokens") throw new Error(`Output truncated (max_tokens) for ${req.label}`);
      const parsed = response.parsed_output;
      if (parsed == null) throw new Error(`Structured output missing for ${req.label}`);
      // Validate again with the caller's schema: refinements are not part of the JSON schema.
      const data = req.schema.parse(parsed);
      return { data, model, usage };
    } catch (e) {
      throw withUsage(e, usage);
    }
  }
}
