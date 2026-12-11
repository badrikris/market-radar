/**
 * Grounding checks applied to every AI output before it is stored (section 45):
 * no invented links, no invented quotations, no references to unknown signals,
 * and evidence levels capped by the evidence actually available.
 */

const URL_RE = /https?:\/\/[^\s)<>"']+/gi;

/** Removes URLs that are not in the allowed set (the sources the agent was given). */
export function stripUnknownUrls(text: string, allowed: Set<string>): string {
  return text.replace(URL_RE, (u) => (allowed.has(u.replace(/[.,;]+$/, "")) ? u : "[link removed: not in sources]"));
}

const QUOTE_RE = /[“"]([^”"]{20,400})[”"]/g;

/** Quotations must appear verbatim (whitespace-insensitive) in a source; otherwise the quote marks are removed. */
export function verifyQuotes(text: string, sourceTexts: string[]): { text: string; invalid: string[] } {
  const norm = (s: string) => s.toLowerCase().replace(/[\s ]+/g, " ").replace(/[‘’]/g, "'").trim();
  const corpus = sourceTexts.map(norm);
  const invalid: string[] = [];
  const out = text.replace(QUOTE_RE, (m, inner: string) => {
    if (corpus.some((c) => c.includes(norm(inner)))) return m;
    invalid.push(inner);
    return inner;
  });
  return { text: out, invalid };
}

export function filterKnownIds(ids: string[], known: Set<string>): string[] {
  return [...new Set(ids.filter((id) => known.has(id)))];
}

/**
 * Level 3 ("Supported insight") requires multiple independent credible sources.
 * With one independent source the cap is level 2; with none, level 1.
 */
export function capEvidenceLevel(proposed: number, independentSources: number): 1 | 2 | 3 {
  const p = Math.min(3, Math.max(1, Math.round(proposed || 1)));
  const cap = independentSources >= 2 ? 3 : independentSources === 1 ? 2 : 1;
  return Math.min(p, cap) as 1 | 2 | 3;
}

/** Applies URL and quote checks to all string fields of an object (deep). */
export function groundDeep<T>(value: T, allowedUrls: Set<string>, sourceTexts: string[], invalidQuotes: string[] = []): T {
  if (typeof value === "string") {
    const q = verifyQuotes(stripUnknownUrls(value, allowedUrls), sourceTexts);
    invalidQuotes.push(...q.invalid);
    return q.text as T;
  }
  if (Array.isArray(value)) return value.map((v) => groundDeep(v, allowedUrls, sourceTexts, invalidQuotes)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, groundDeep(v, allowedUrls, sourceTexts, invalidQuotes)])) as T;
  }
  return value;
}

const GENERIC = [/ai is revolutioni[sz]ing/i, /the market is evolving rapidly/i, /exciting opportunit/i, /digital transformation is accelerating/i, /monitor the market closely/i, /game[- ]changer/i];

/** Flags generic filler that fails the "So what?" test. */
export function isGeneric(text: string): boolean {
  return GENERIC.some((g) => g.test(text));
}
