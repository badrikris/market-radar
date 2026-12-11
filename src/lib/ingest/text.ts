import { createHash } from "node:crypto";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…" };

export function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

/** Converts HTML to plain text. Output is never rendered as HTML. */
export function stripHtml(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style|noscript|iframe|svg)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

export function normaliseTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+[|–—-]\s+[^|–—-]{2,40}$/, "") // trailing " | Site Name"
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

/** Content hash on normalised text so whitespace/markup changes do not count as new content. */
export function contentHash(title: string, body: string): string {
  return sha256(normaliseTitle(title) + "\n" + body.toLowerCase().replace(/\s+/g, " ").trim().slice(0, 5000));
}

/** Word-shingle Jaccard similarity for headline and body comparison. */
export function shingleSimilarity(a: string, b: string, k = 2): number {
  const sh = (s: string) => {
    const w = normaliseTitle(s).split(" ").filter(Boolean);
    const set = new Set<string>();
    if (w.length < k) w.forEach((x) => set.add(x));
    for (let i = 0; i + k <= w.length; i++) set.add(w.slice(i, i + k).join(" "));
    return set;
  };
  const A = sh(a), B = sh(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  A.forEach((x) => B.has(x) && inter++);
  return inter / (A.size + B.size - inter);
}

export function truncateWords(s: string, maxChars: number): string {
  if (s.length <= maxChars) return s;
  const cut = s.slice(0, maxChars);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), maxChars - 20)).replace(/[,;:.\s]+$/, "") + "…";
}

/** First sentences of a text, used for extractive (non-generated) factual summaries. */
export function leadSentences(s: string, maxChars = 320): string {
  const sentences = s.replace(/\s+/g, " ").match(/[^.!?]+[.!?]+(\s|$)/g) ?? [s];
  let out = "";
  for (const sen of sentences) {
    if ((out + sen).length > maxChars) break;
    out += sen;
  }
  return (out || truncateWords(s, maxChars)).trim();
}
