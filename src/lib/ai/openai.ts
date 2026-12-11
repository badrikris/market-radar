import OpenAI from "openai";
import { z } from "zod";
import { withUsage, type AiProvider, type StructuredRequest, type StructuredResult } from "./types";

/** OpenAI (or any OpenAI-compatible endpoint via OPENAI_BASE_URL). Uses JSON mode plus Zod validation with one repair attempt. */
export class OpenAiProvider implements AiProvider {
  readonly name = "openai" as const;
  private client: OpenAI;

  constructor(apiKey: string, baseURL?: string) {
    this.client = new OpenAI({ apiKey, baseURL, maxRetries: 3, timeout: 5 * 60_000 });
  }

  async generate<T>(req: StructuredRequest<T>, model: string): Promise<StructuredResult<T>> {
    const jsonSchema = JSON.stringify(z.toJSONSchema(req.schema as z.ZodType, { io: "input" }));
    const system = `${req.system}\n\nRespond with a single JSON object that validates against this JSON Schema:\n${jsonSchema}`;
    const usage = { inputTokens: 0, outputTokens: 0 };
    const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
      { role: "system", content: system },
      { role: "user", content: req.user },
    ];
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await this.client.chat.completions.create({
        model,
        messages,
        response_format: { type: "json_object" },
        max_completion_tokens: req.maxTokens ?? 8000,
      });
      usage.inputTokens += r.usage?.prompt_tokens ?? 0;
      usage.outputTokens += r.usage?.completion_tokens ?? 0;
      const text = r.choices[0]?.message?.content ?? "";
      try {
        const data = req.schema.parse(JSON.parse(text));
        return { data, model, usage };
      } catch (e) {
        if (attempt === 1) throw withUsage(new Error(`Invalid structured output for ${req.label}: ${(e as Error).message.slice(0, 400)}`), usage);
        messages.push({ role: "assistant", content: text });
        messages.push({ role: "user", content: `That output failed validation: ${(e as Error).message.slice(0, 800)}. Return corrected JSON only.` });
      }
    }
    throw new Error("unreachable");
  }
}
