import OpenAI from "openai";
import type { Embedder } from "./types";

export const EMBEDDING_DIM = 1024;

/** FNV-1a 32-bit hash. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const STOP = new Set("a an and are as at be by for from has have in into is it its of on or that the this to was were will with new says said".split(" "));

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP.has(t));
}

/**
 * Deterministic lexical embedding (hashed unigrams + bigrams). It is not semantic, but it is free,
 * works offline and gives useful near-duplicate detection. Used when no embedding provider is set.
 */
export function localEmbed(text: string, dim = EMBEDDING_DIM): number[] {
  const v = new Array<number>(dim).fill(0);
  const toks = tokenize(text);
  const add = (feature: string, w: number) => {
    const h = hash(feature);
    v[h % dim] += (h & 0x80000000 ? -1 : 1) * w;
  };
  toks.forEach((t, i) => {
    add(t, 1);
    if (i > 0) add(`${toks[i - 1]}_${t}`, 0.7);
  });
  const norm = Math.sqrt(v.reduce((a, x) => a + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export const toPgVector = (v: number[] | null | undefined) => (v ? `[${v.map((x) => Number(x.toFixed(6))).join(",")}]` : null);
export const fromPgVector = (s: string | null | undefined): number[] | null => (s ? (JSON.parse(s) as number[]) : null);

export class LocalEmbedder implements Embedder {
  readonly name = "local-lexical";
  readonly semantic = false;
  async embed(texts: string[]) {
    return texts.map((t) => localEmbed(t));
  }
}

export class OpenAiEmbedder implements Embedder {
  readonly name: string;
  readonly semantic = true;
  private client: OpenAI;
  constructor(apiKey: string, private model: string, baseURL?: string) {
    this.client = new OpenAI({ apiKey, baseURL });
    this.name = `openai:${model}`;
  }
  async embed(texts: string[]) {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += 96) {
      const r = await this.client.embeddings.create({ model: this.model, input: texts.slice(i, i + 96).map((t) => t.slice(0, 8000)), dimensions: EMBEDDING_DIM });
      out.push(...r.data.map((d) => d.embedding));
    }
    return out;
  }
}

export class VoyageEmbedder implements Embedder {
  readonly name: string;
  readonly semantic = true;
  constructor(private apiKey: string, private model: string) {
    this.name = `voyage:${model}`;
  }
  async embed(texts: string[]) {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += 64) {
      const res = await fetch("https://api.voyageai.com/v1/embeddings", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({ model: this.model, input: texts.slice(i, i + 64).map((t) => t.slice(0, 8000)), output_dimension: EMBEDDING_DIM }),
      });
      if (!res.ok) throw new Error(`Voyage embeddings failed: ${res.status}`);
      const j = (await res.json()) as { data: { embedding: number[] }[] };
      out.push(...j.data.map((d) => d.embedding));
    }
    return out;
  }
}
