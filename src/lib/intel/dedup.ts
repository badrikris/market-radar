import { cosine } from "@/lib/ai/embeddings";
import { normaliseTitle, shingleSimilarity } from "@/lib/ingest/text";

export interface EventCandidate {
  id: string;
  title: string;
  description: string;
  eventDate: Date | null;
  organisations: string[];
  embedding: number[] | null;
  articleHashes: string[];
}

export interface IncomingArticle {
  title: string;
  description: string;
  contentHash: string;
  publishedAt: Date | null;
  organisations: string[];
  embedding: number[] | null;
}

export interface MatchResult {
  eventId: string | null;
  reason: "content_hash" | "headline" | "semantic" | "none";
  syndicated: boolean;
  score: number;
}

const DAY = 86_400_000;

/**
 * Historian event matching. Combines content hashes (syndication), headline similarity, embedding
 * similarity, organisation overlap and event-date proximity. Conservative: when unsure, creates a new
 * event, because a missed merge only costs a duplicate card while a wrong merge hides news.
 */
export function matchEvent(a: IncomingArticle, candidates: EventCandidate[], opts: { semanticEmbeddings: boolean }): MatchResult {
  let best: MatchResult = { eventId: null, reason: "none", syndicated: false, score: 0 };
  for (const c of candidates) {
    if (c.articleHashes.includes(a.contentHash)) return { eventId: c.id, reason: "content_hash", syndicated: true, score: 1 };
    const days = a.publishedAt && c.eventDate ? Math.abs(a.publishedAt.getTime() - c.eventDate.getTime()) / DAY : 1;
    if (days > 10) continue;
    const orgOverlap = a.organisations.some((o) => c.organisations.includes(o));
    const orgConflict = a.organisations.length > 0 && c.organisations.length > 0 && !orgOverlap;
    if (orgConflict) continue;
    const headline = Math.max(shingleSimilarity(a.title, c.title, 2), shingleSimilarity(a.title, c.title, 1) * 0.85);
    const sem = a.embedding && c.embedding ? cosine(a.embedding, c.embedding) : 0;
    const semThreshold = opts.semanticEmbeddings ? 0.86 : 0.72;
    let score = 0;
    let reason: MatchResult["reason"] = "none";
    if (headline >= 0.6 && days <= 7) {
      score = headline;
      reason = "headline";
    } else if (sem >= semThreshold && days <= 4 && (orgOverlap || (a.organisations.length === 0 && headline >= 0.3))) {
      score = sem;
      reason = "semantic";
    }
    if (score > best.score) best = { eventId: c.id, reason, syndicated: false, score };
  }
  return best;
}

/** Signals of a material update (section 29). Repetition, wording changes and thumbnails are not material. */
const MATERIAL_PATTERNS: { type: string; re: RegExp }[] = [
  { type: "pricing", re: /(\$|€|£|usd|eur|gbp)\s?\d|per (article|user|seat|month|year)|pricing (starts|is)|priced at/i },
  { type: "customers", re: /(customers? (include|such as)|signed (a|an|with)|selected by|adopted by|deployed (at|by)|first customer)/i },
  { type: "availability", re: /(now available|general(ly)? availab|rolls? out to|launch(es|ed) in|available (from|to all))/i },
  { type: "financial", re: /(\d+(\.\d+)?\s?(million|billion|m|bn)\b|revenue|valuation|deal (value|worth))/i },
  { type: "regulatory", re: /(approved|adopted|enters? into force|comes? into force|final rule|signed into law|ruling)/i },
  { type: "capability", re: /(benchmark|accuracy of|supports? (\d+|multiple)|integrat(es|ion) with|new feature)/i },
  { type: "contradiction", re: /(denied|disputed|retracted|reversed|delayed|cancell?ed|paused|walked back|correction)/i },
];

export interface MaterialityResult {
  material: boolean;
  changeTypes: string[];
  summary: string | null;
}

/** Heuristic materiality: a new fact type, or a new figure, that the event did not already contain. */
export function assessMateriality(eventText: string, articleText: string, syndicated: boolean): MaterialityResult {
  if (syndicated) return { material: false, changeTypes: [], summary: null };
  const before = eventText.toLowerCase();
  const after = articleText.toLowerCase();
  const types: string[] = [];
  for (const p of MATERIAL_PATTERNS) {
    const inNew = p.re.test(after);
    const inOld = p.re.test(before);
    if (inNew && !inOld) types.push(p.type);
  }
  const figures = (s: string) => new Set((s.match(/(\$|€|£)?\d[\d,.]*\s?(%|million|billion|bn|m\b)?/g) ?? []).map((x) => x.replace(/\s/g, "")).filter((x) => x.length >= 3 && !/^(19|20)\d\d$/.test(x)));
  const oldF = figures(before);
  const newFigures = [...figures(after)].filter((f) => !oldF.has(f) && /[$€£%]|million|billion|bn/.test(f));
  if (newFigures.length && !types.includes("financial") && !types.includes("pricing")) types.push("new_figures");
  const material = types.length > 0;
  return { material, changeTypes: types, summary: material ? `New information: ${types.join(", ").replace(/_/g, " ")}${newFigures.length ? ` (${newFigures.slice(0, 3).join(", ")})` : ""}.` : null };
}

export function titleKey(title: string) {
  return normaliseTitle(title).split(" ").slice(0, 12).join(" ");
}
