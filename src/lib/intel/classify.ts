import { ADJACENT_KEYWORDS, CATEGORY_TO_LENS, FRICTION_PHRASES, PRODUCT_MANAGEMENT_TERMS, SIGNAL_CATEGORIES, STM_TERMS, TECHNOLOGIES, THEMES, VALUE_CHAIN_STAGES, type SignalCategory } from "@/lib/config/taxonomy";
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
  /** Inside STM and scholarly communication (STM terms, a watched organisation or a value chain stage). */
  publishingRelevant: boolean;
  /** Product management practice content (a product management source, or two or more PM terms). */
  productManagement: boolean;
  /** From a core STM source (publishing, primary, research or regulatory feeds). Such items reach the curator even without STM terms. */
  fromCoreSource: boolean;
  dims: { strategicRelevance: number; businessImpact: number; urgency: number };
}

const CORE_SOURCE_CATEGORIES = new Set(["publishing", "primary", "research", "regulatory"]);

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
  const pmHits = countMatches(text, PRODUCT_MANAGEMENT_TERMS);
  const productManagement = input.sourceCategory === "product_management" || pmHits >= 2;

  const themes = Object.entries(THEMES).filter(([, t]) => countMatches(text, t.keywords) >= 1).map(([k]) => k);
  const technologies = Object.entries(TECHNOLOGIES).filter(([, kws]) => countMatches(text, kws) >= 1).map(([k]) => k);
  const stages = Object.entries(VALUE_CHAIN_STAGES).filter(([, kws]) => countMatches(text, kws) >= 1).map(([k]) => k);
  const products = ctx.products.filter((p) => p.keywords.length && countMatches(text, p.keywords) >= 1).map((p) => p.name);
  const matchedOrgs = matchOrganisations(rawText, orgs);
  const friction = FRICTION_PHRASES.filter((p) => text.includes(p));
  const adjacentIndustry = Object.entries(ADJACENT_KEYWORDS).find(([, kws]) => countMatches(text, kws) >= 1)?.[0]
    ?? (input.sourceCategory === "adjacent" ? "publishing_and_information" : null);
  const fromCoreSource = CORE_SOURCE_CATEGORIES.has(input.sourceCategory);
  const stmHits = countMatches(text, STM_TERMS);
  // Organisations that are off the watchlist (for example general AI platforms) do not make an item STM-relevant.
  const publishingRelevant = stmHits >= 1 || matchedOrgs.some((o) => o.onWatchlist) || stages.length > 0;
  // Product management articles keep their own category unless they are clearly about STM news.
  if (productManagement && (input.sourceCategory === "product_management" || bestScore < 4) && !(publishingRelevant && bestScore >= 4)) best = "product_management";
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
    : best === "product_management" ? "opinion"
    : best === "acquisition" || best === "partnership" || best === "pricing" ? "strategic"
    : "news";

  const maxImportance = Math.max(0, ...matchedOrgs.map((o) => (o.onWatchlist ? o.strategicImportance : 2)));
  const relevance = clamp(1 + (publishingRelevant ? 1 : 0) + (productManagement && !publishingRelevant ? 1 : 0) + Math.min(1.5, (products.length + stages.length) * 0.4) + (maxImportance >= 4 ? 1 : maxImportance >= 3 ? 0.5 : 0) + Math.min(1, keywordHits * 0.5) + (adjacentIndustry && technologies.length ? 0.5 : 0));
  const impactBase: Partial<Record<SignalCategory, number>> = { acquisition: 4, financial: 3.5, regulation: 3.5, pricing: 3.5, funding: 3, product: 3, partnership: 3, integrity: 3, standards: 2.5, talent: 2, technology: 2.5, research: 2, customer_pain: 3, community: 1.5, open_science: 3, research_assessment: 2.5, product_management: 2 };
  const impact = clamp((impactBase[best] ?? 2) + (maxImportance >= 4 ? 0.5 : 0));
  const urgency = clamp(best === "regulation" ? (/(in force|takes effect|deadline|effective from|comes into force)/.test(text) ? 4 : 3) : best === "acquisition" || best === "pricing" ? 3 : 2);

  return {
    category: best, contentType, organisations: matchedOrgs.map((o) => o.name), themes, technologies, valueChainStages: stages,
    tnqProducts: products, lenses: [...lenses], adjacentIndustry, frictionPhrases: friction, publishingRelevant, productManagement, fromCoreSource,
    dims: { strategicRelevance: relevance, businessImpact: impact, urgency },
  };
}

const clamp = (n: number) => Math.round(Math.min(5, Math.max(1, n)));

export function reliabilityToEvidence(rel: string, independentSources: number): number {
  const base = rel === "high" ? 3 : rel === "medium" ? 2 : 1;
  return clamp(base + Math.min(2, Math.max(0, independentSources - 1)));
}
