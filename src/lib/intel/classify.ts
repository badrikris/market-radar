import { ADJACENT_KEYWORDS, CATEGORY_TO_LENS, FRICTION_PHRASES, SIGNAL_CATEGORIES, TECHNOLOGIES, THEMES, VALUE_CHAIN_STAGES, type SignalCategory } from "@/lib/config/taxonomy";
import type { OrgContext } from "@/lib/config/defaults";

export interface OrgRef {
  name: string;
  aliases: string[];
  strategicImportance: number;
  onWatchlist: boolean;
}

export interface HeuristicClassification {
  category: SignalCategory;
  contentType: "breaking" | "news" | "research" | "strategic" | "regulatory" | "product" | "financial" | "community" | "opinion";
  organisations: string[];
  themes: string[];
  technologies: string[];
  valueChainStages: string[];
  tnqProducts: string[];
  lenses: string[];
  adjacentIndustry: string | null;
  frictionPhrases: string[];
  publishingRelevant: boolean;
  dims: { strategicRelevance: number; businessImpact: number; urgency: number };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRe = (k: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${esc(k.toLowerCase())}`, "u");

function countMatches(text: string, keywords: readonly string[]) {
  return keywords.reduce((n, k) => n + (k && wordRe(k).test(text) ? 1 : 0), 0);
}

export function matchOrganisations(text: string, orgs: OrgRef[]): OrgRef[] {
  return orgs.filter((o) =>
    [o.name, ...o.aliases].some((n) => n.length >= 3 && new RegExp(`(^|[^\\p{L}\\p{N}])${esc(n)}([^\\p{L}\\p{N}]|$)`, "u").test(text)),
  );
}

const PUBLISHING_TERMS = ["publish", "journal", "scholarly", "peer review", "manuscript", "researcher", "open access", "preprint", "citation", "library", "librarian", "academic", "university press", "retraction", "doi", "editorial"];

/**
 * Deterministic classification. Used on every article (cheap), and as the full classification
 * when no AI provider is configured. Interpretation fields are intentionally not produced here.
 */
export function classifyHeuristic(input: { title: string; description: string; content: string; sourceCategory: string; sourceReliability: string }, orgs: OrgRef[], ctx: OrgContext, extraKeywords: string[] = []): HeuristicClassification {
  const head = `${input.title}\n${input.description}`.toLowerCase();
  const text = `${head}\n${input.content.slice(0, 4000).toLowerCase()}`;
  const rawText = `${input.title}\n${input.description}\n${input.content.slice(0, 4000)}`;

  // Category: headline matches count double.
  let best: SignalCategory = "technology", bestScore = 0;
  for (const [cat, def] of Object.entries(SIGNAL_CATEGORIES) as [SignalCategory, { keywords: readonly string[] }][]) {
    const s = countMatches(head, def.keywords) * 2 + countMatches(text, def.keywords);
    if (s > bestScore) { best = cat; bestScore = s; }
  }
  if (input.sourceCategory === "community" && bestScore < 3) best = "community";
  if (bestScore === 0 && input.sourceCategory === "research") best = "research";

  const themes = Object.entries(THEMES).filter(([, t]) => countMatches(text, t.keywords) >= 1).map(([k]) => k);
  const technologies = Object.entries(TECHNOLOGIES).filter(([, kws]) => countMatches(text, kws) >= 1).map(([k]) => k);
  const stages = Object.entries(VALUE_CHAIN_STAGES).filter(([, kws]) => countMatches(text, kws) >= 1).map(([k]) => k);
  const products = ctx.products.filter((p) => p.keywords.length && countMatches(text, p.keywords) >= 1).map((p) => p.name);
  const matchedOrgs = matchOrganisations(rawText, orgs);
  const friction = FRICTION_PHRASES.filter((p) => text.includes(p));
  const adjacentIndustry = Object.entries(ADJACENT_KEYWORDS).find(([, kws]) => countMatches(text, kws) >= 1)?.[0] ?? null;
  const publishingHits = countMatches(text, PUBLISHING_TERMS);
  const publishingRelevant = publishingHits >= 1 || matchedOrgs.length > 0 || stages.length > 0;
  const keywordHits = countMatches(text, extraKeywords);

  const lenses = new Set<string>();
  const l = CATEGORY_TO_LENS[best];
  if (l) lenses.add(l);
  if (friction.length) lenses.add("friction");
  if (best === "talent") lenses.add("talent");

  const contentType: HeuristicClassification["contentType"] =
    best === "regulation" ? "regulatory"
    : best === "research" ? "research"
    : best === "financial" ? "financial"
    : best === "product" ? "product"
    : best === "community" ? "community"
    : best === "acquisition" || best === "partnership" || best === "pricing" ? "strategic"
    : "news";

  const maxImportance = Math.max(0, ...matchedOrgs.map((o) => (o.onWatchlist ? o.strategicImportance : 2)));
  const relevance = clamp(1 + (publishingRelevant ? 1 : 0) + Math.min(1.5, (products.length + stages.length) * 0.4) + (maxImportance >= 4 ? 1 : maxImportance >= 3 ? 0.5 : 0) + Math.min(1, keywordHits * 0.5) + (adjacentIndustry && technologies.length ? 0.5 : 0));
  const impactBase: Partial<Record<SignalCategory, number>> = { acquisition: 4, financial: 3.5, regulation: 3.5, pricing: 3.5, funding: 3, product: 3, partnership: 3, integrity: 3, standards: 2.5, talent: 2, technology: 2.5, research: 2, customer_pain: 3, community: 1.5 };
  const impact = clamp((impactBase[best] ?? 2) + (maxImportance >= 4 ? 0.5 : 0));
  const urgency = clamp(best === "regulation" ? (/(in force|takes effect|deadline|effective from|comes into force)/.test(text) ? 4 : 3) : best === "acquisition" || best === "pricing" ? 3 : 2);

  return {
    category: best, contentType, organisations: matchedOrgs.map((o) => o.name), themes, technologies, valueChainStages: stages,
    tnqProducts: products, lenses: [...lenses], adjacentIndustry, frictionPhrases: friction, publishingRelevant,
    dims: { strategicRelevance: relevance, businessImpact: impact, urgency },
  };
}

const clamp = (n: number) => Math.round(Math.min(5, Math.max(1, n)));

export function reliabilityToEvidence(rel: string, independentSources: number): number {
  const base = rel === "high" ? 3 : rel === "medium" ? 2 : 1;
  return clamp(base + Math.min(2, Math.max(0, independentSources - 1)));
}
