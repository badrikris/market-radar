/**
 * Deterministic validity checks (layer A). Pure functions: no database, no AI.
 * Each check returns findings; the caller decides which certain failures justify an action.
 */
import { capEvidenceLevel, isGeneric, stripUnknownUrls, verifyQuotes } from "@/lib/intel/grounding";
import { scoreOpportunity, type OpportunityDims, type OpportunityWeights } from "@/lib/intel/scoring";
import { independentHosts } from "@/lib/pipeline/agents/synthesis";
import { checkUrlSyntax } from "@/lib/security/url-safety";
import type { OrgContext } from "@/lib/config/defaults";
import type { Finding, SubjectType } from "./types";

export interface SignalRef {
  id: string;
  eventId: string;
  headline: string;
  factualSummary: string;
  sourceUrl: string | null;
  relatedSourceUrls: { url: string; syndicated?: boolean }[];
  publicationDate: string | null;
  eventDate: string | null;
  /** Article texts for this signal's event (descriptions and bodies), used to verify quotations. */
  articleTexts: string[];
  articleUrls: string[];
}

type Subject = { type: SubjectType; id: string };
const f = (s: Subject, check: string, severity: Finding["severity"], message: string, details?: Record<string, unknown>, score?: number | null): Finding => ({
  subjectType: s.type, subjectId: s.id, check, severity, message, details, score: score ?? null,
});

/** All string values of an object (deep), for link/quote/generic checks. */
export function stringsOf(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => stringsOf(v, out));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => stringsOf(v, out));
  return out;
}

// ── Generic language ─────────────────────────────────────────────────────────

const EXTRA_GENERIC = [
  /rapidly evolving/i, /paradigm shift/i, /unlock(ing)? (new )?value/i, /leverag(e|ing) synergies/i, /in today'?s fast[- ]paced/i,
  /ever[- ]changing landscape/i, /cutting[- ]edge solutions?/i, /stay ahead of the curve/i, /next[- ]generation solutions?/i,
  /holistic approach/i, /seamless(ly)? integrat/i, /transform(ing|ative)? the industry/i,
];

export function genericPhrases(text: string): string[] {
  const hits: string[] = [];
  if (isGeneric(text)) hits.push("generic filler (core list)");
  for (const re of EXTRA_GENERIC) {
    const m = re.exec(text);
    if (m) hits.push(m[0]);
  }
  return hits;
}

export function checkGeneric(s: Subject, texts: string[]): Finding[] {
  const hits = [...new Set(texts.flatMap(genericPhrases))];
  return hits.length ? [f(s, "generic_language", "warning", `Generic language that fails the "So what?" test: ${hits.slice(0, 4).map((h) => `"${h}"`).join(", ")}.`, { phrases: hits })] : [];
}

// ── Specificity ("So what?") ────────────────────────────────────────────────

const PLACEHOLDER = /^(n\/?a|none|unknown|unclear|tbd|tbc|todo|-+|\.+|x|y|z|various|see above|not applicable|to be determined)\.?$/i;

/** A field is specific when it is non-empty, not a placeholder, has some substance and is not generic filler. */
export function isSpecific(text: string | null | undefined, minWords = 5): boolean {
  const t = (text ?? "").trim();
  if (!t || PLACEHOLDER.test(t)) return false;
  if (t.split(/\s+/).length < minWords) return false;
  return genericPhrases(t).length === 0;
}

export const SO_WHAT_FIELDS = ["what_changed", "evidence", "significance", "who_is_affected", "uncertainties", "next_investigation"] as const;

export function checkSoWhat(s: Subject, framework: Record<string, unknown> | null | undefined): Finding[] {
  const fw = framework ?? {};
  const weak = SO_WHAT_FIELDS.filter((k) => !isSpecific(typeof fw[k] === "string" ? (fw[k] as string) : ""));
  const score = Math.round(((SO_WHAT_FIELDS.length - weak.length) / SO_WHAT_FIELDS.length) * 100) / 100;
  if (!weak.length) return [];
  const severity = weak.length === SO_WHAT_FIELDS.length ? "critical" : weak.length >= 3 ? "warning" : "info";
  return [f(s, "so_what_completeness", severity, `"So what?" framework incomplete or vague: ${weak.map((w) => w.replace(/_/g, " ")).join(", ")}.`, { weakFields: weak }, score)];
}

// ── Evidence ────────────────────────────────────────────────────────────────

/** Supporting signals must exist; returns the resolved signals for further checks. */
export function checkSupport(s: Subject, ids: string[], byId: Map<string, SignalRef>): { findings: Finding[]; signals: SignalRef[]; unsupported: boolean } {
  const signals = ids.map((i) => byId.get(i)).filter((x): x is SignalRef => !!x);
  const missing = ids.filter((i) => !byId.has(i));
  if (!signals.length) {
    return { findings: [f(s, "supporting_signals", "critical", ids.length ? `None of the ${ids.length} cited signals exist.` : "No supporting signals are cited.", { missing })], signals, unsupported: true };
  }
  const findings = missing.length ? [f(s, "supporting_signals", "warning", `${missing.length} of ${ids.length} cited signals no longer exist.`, { missing })] : [];
  return { findings, signals, unsupported: false };
}

export function checkSourceUrls(s: Subject, signals: SignalRef[]): Finding[] {
  const bad = signals.filter((x) => !x.sourceUrl || !checkUrlSyntax(x.sourceUrl).ok);
  if (!bad.length) return [];
  return [f(s, "source_urls", bad.length === signals.length ? "critical" : "warning", `${bad.length} cited signal(s) have no valid source URL.`, { signalIds: bad.map((b) => b.id) })];
}

export function evidenceCap(signals: SignalRef[]): { independent: number; cap: 1 | 2 | 3 } {
  const independent = signals.length ? independentHosts(signals.map((x) => ({ source_url: x.sourceUrl ?? "", related_source_urls: x.relatedSourceUrls ?? [] }))) : 0;
  return { independent, cap: capEvidenceLevel(3, independent) };
}

/** Returns a finding (and the level it should be) when the stored level exceeds what independent sources support. */
export function checkEvidenceLevel(s: Subject, level: number, signals: SignalRef[]): { findings: Finding[]; cappedTo: number | null } {
  if (level >= 4) return { findings: [], cappedTo: null }; // handled by the validation check
  const { independent, cap } = evidenceCap(signals);
  if (level <= cap) return { findings: [], cappedTo: null };
  return {
    findings: [f(s, "evidence_level", "critical", `Evidence level ${level} overclaims: ${independent} independent non-syndicated source(s) support at most level ${cap}.`, { level, cap, independentSources: independent })],
    cappedTo: cap,
  };
}

export function checkConfidence(s: Subject, level: number, confidence: string | null, speculative: boolean): Finding[] {
  const out: Finding[] = [];
  if (confidence === "high" && level <= 1) out.push(f(s, "confidence_consistency", "warning", "High confidence on a level-1 hypothesis.", { level, confidence }));
  if (speculative && level > 1) out.push(f(s, "critic_speculative", "warning", "The Critic flagged this as speculation presented as fact, but the evidence level is above 1.", { level }));
  return out;
}

// ── Dates, quotations, links ───────────────────────────────────────────────

export function checkDates(s: Subject, signals: SignalRef[], now: Date): Finding[] {
  const problems: { signalId: string; problem: string }[] = [];
  for (const x of signals) problems.push(...datePlausibility(x, now).map((p) => ({ signalId: x.id, problem: p })));
  return problems.length ? [f(s, "date_plausibility", "warning", `Implausible dates on cited signals: ${problems.slice(0, 3).map((p) => p.problem).join("; ")}.`, { problems })] : [];
}

export function datePlausibility(x: Pick<SignalRef, "publicationDate" | "eventDate">, now: Date): string[] {
  const out: string[] = [];
  const day = 86_400_000;
  const pub = x.publicationDate ? new Date(x.publicationDate).getTime() : null;
  const ev = x.eventDate ? new Date(x.eventDate).getTime() : null;
  if (pub != null && pub > now.getTime() + day) out.push("publication date is in the future");
  if (pub != null && pub < Date.UTC(1990, 0, 1)) out.push("publication date before 1990");
  if (ev != null && (ev < now.getTime() - 15 * 365 * day || ev > now.getTime() + 5 * 365 * day)) out.push("event date more than 15 years ago or 5 years ahead");
  // Reporting on an event more than two years before it happens is unusual for news coverage.
  if (ev != null && pub != null && ev - pub > 2 * 365 * day) out.push("event date more than two years after publication");
  return out;
}

export function checkQuotes(s: Subject, texts: string[], corpus: string[]): Finding[] {
  const invalid = texts.flatMap((t) => verifyQuotes(t, corpus).invalid);
  return invalid.length ? [f(s, "quotations", "critical", `${invalid.length} quotation(s) not found verbatim in the cited sources.`, { quotes: invalid.slice(0, 5) })] : [];
}

export function checkLinks(s: Subject, texts: string[], allowed: Set<string>): Finding[] {
  const unknown: string[] = [];
  for (const t of texts) {
    if (stripUnknownUrls(t, allowed) === t) continue;
    for (const m of t.matchAll(/https?:\/\/[^\s)<>"']+/gi)) {
      const u = m[0].replace(/[.,;]+$/, "");
      if (!allowed.has(u)) unknown.push(u);
    }
  }
  return unknown.length ? [f(s, "unknown_links", "critical", `${unknown.length} link(s) do not point to any cited source.`, { urls: [...new Set(unknown)].slice(0, 10) })] : [];
}

export function allowedUrlsFor(signals: SignalRef[], extra: (string | null | undefined)[] = []): Set<string> {
  const s = new Set<string>();
  for (const x of signals) {
    if (x.sourceUrl) s.add(x.sourceUrl);
    for (const r of x.relatedSourceUrls ?? []) s.add(r.url);
    for (const u of x.articleUrls) s.add(u);
  }
  for (const u of extra) if (u) s.add(u);
  return s;
}

export const corpusFor = (signals: SignalRef[], extra: string[] = []) => [...signals.flatMap((x) => [x.headline, x.factualSummary, ...x.articleTexts]), ...extra];

// ── Opportunity-specific ────────────────────────────────────────────────────

const SOLUTION_START = /^\s*(build|launch|create|develop|offer|introduce|deploy|implement|provide|sell|add|integrate|productise|productize|make)\b/i;
const SOLUTION_NOUN = /^\s*(an?|the|our)\s+([\w-]+\s+){0,4}(tool|platform|solution|product|app|application|service|module|plug-?in|feature|dashboard|engine|marketplace|offering|suite|system|api)\b/i;

/** True when the text describes something to build rather than a customer problem. */
export function looksLikeSolution(text: string | null | undefined): boolean {
  const t = (text ?? "").trim();
  return !!t && (SOLUTION_START.test(t) || SOLUTION_NOUN.test(t));
}

export function checkProblemFraming(s: Subject, o: { name: string; customer_problem: string; job_to_be_done: string | null }): Finding[] {
  const out: Finding[] = [];
  if (looksLikeSolution(o.customer_problem)) {
    out.push(f(s, "problem_framing", "warning", "Customer problem is framed as a solution or feature, not as a customer problem.", { customer_problem: o.customer_problem.slice(0, 200) }));
  } else if (looksLikeSolution(o.name)) {
    out.push(f(s, "problem_framing", "info", "Opportunity name describes a solution; consider naming the customer problem.", { name: o.name }));
  }
  const jtbd = (o.job_to_be_done ?? "").trim();
  if (!jtbd || PLACEHOLDER.test(jtbd)) out.push(f(s, "jtbd", "warning", "No job to be done is stated."));
  else if (!/\bwhen\b/i.test(jtbd) || !/\b(wants?|needs?|tries|trying|has) to\b/i.test(jtbd)) {
    out.push(f(s, "jtbd", "info", 'Job to be done does not follow "When <situation>, <customer> wants to <motivation>, so they can <outcome>".', { job_to_be_done: jtbd.slice(0, 200) }));
  }
  return out;
}

export const RISK_TYPES = ["value", "usability", "feasibility", "viability"] as const;
interface Assumption { statement?: string; risk?: string; importance?: string; evidence?: string }
interface PlanItem { activity?: string; tests_assumption?: string; success_signal?: string }

export function checkRiskCoverage(s: Subject, assumptions: Assumption[]): Finding[] {
  const covered = new Set(assumptions.map((a) => a.risk).filter(Boolean));
  const missing = RISK_TYPES.filter((r) => !covered.has(r));
  const n = RISK_TYPES.length - missing.length;
  if (n >= 3) return [];
  return [f(s, "risk_coverage", "warning", `Assumptions cover ${n} of 4 product risks; missing ${missing.join(", ")}.`, { missing }, n)];
}

const STOP = new Set(["the", "and", "for", "with", "that", "this", "will", "they", "their", "from", "into", "have", "are", "our", "can", "who", "would", "should", "about", "more", "than", "able", "pay", "using", "use"]);
export function tokens(text: string): Set<string> {
  return new Set(
    text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/)
      .filter((w) => w.length >= 3 && !STOP.has(w))
      .map((w) => w.replace(/(ing|ers|er|es|s)$/, "")),
  );
}
const overlap = (a: Set<string>, b: Set<string>) => {
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n;
};
export function textMatches(a: string, b: string, threshold = 0.5): boolean {
  if (!a.trim() || !b.trim()) return false;
  const la = a.toLowerCase(), lb = b.toLowerCase();
  if (la.includes(lb) || lb.includes(la)) return true;
  const ta = tokens(a), tb = tokens(b);
  const n = overlap(ta, tb);
  return n >= 1 && n / Math.max(1, Math.min(ta.size, tb.size)) >= threshold;
}

export function checkValidationPlan(s: Subject, assumptions: Assumption[], plan: PlanItem[]): Finding[] {
  if (!plan.length) return [f(s, "validation_plan", "warning", "No validation plan.")];
  const riskiest = assumptions.filter((a) => a.importance === "high" && (a.evidence === "none" || a.evidence === "weak") && a.statement);
  if (!riskiest.length) return [];
  const targets = (p: PlanItem) => riskiest.some((a) => textMatches(p.tests_assumption ?? "", a.statement!, 0.4) || (p.tests_assumption ?? "").toLowerCase() === (a.risk ?? "-"));
  const idx = plan.findIndex(targets);
  if (idx < 0) return [f(s, "validation_plan", "warning", `The validation plan does not test any of the ${riskiest.length} riskiest (high-importance, weak-evidence) assumptions.`, { riskiest: riskiest.map((a) => a.statement) })];
  if (idx > 0) return [f(s, "validation_plan", "info", "The riskiest assumption is not tested first.", { firstTargetedStep: idx + 1 })];
  return [];
}

export function checkCommercialEstimate(s: Subject, cp: { estimate?: string | null; assumptions?: string[] } | null | undefined): Finding[] {
  if (cp?.estimate && !(cp.assumptions ?? []).length) return [f(s, "commercial_estimate", "critical", "Commercial estimate is stated without any assumptions.", { estimate: cp.estimate })];
  return [];
}

const RTW_STOP = new Set(["expertise", "capabilit", "capability", "experience", "strong", "existing", "deep", "proven", "established", "knowledge", "skill", "team", "relationship", "relationships"]);

/** "Confirmed" right-to-win items must correspond to listed expertise or products in the organisation context. */
export function confirmedCapabilityMatches(item: string, ctx: Pick<OrgContext, "expertise" | "products">): boolean {
  const refs = [...ctx.expertise, ...ctx.products.flatMap((p) => [p.name, ...p.keywords])];
  const ti = new Set([...tokens(item)].filter((t) => !RTW_STOP.has(t)));
  if (!ti.size) return false;
  for (const r of refs) {
    if (r.length >= 4 && item.toLowerCase().includes(r.toLowerCase())) return true;
    const tr = new Set([...tokens(r)].filter((t) => !RTW_STOP.has(t)));
    const n = overlap(ti, tr);
    if (n >= 1 && n / Math.max(1, Math.min(ti.size, tr.size)) >= 0.5) return true;
  }
  return false;
}

export function checkRightToWin(s: Subject, rtw: { confirmed?: string[] } | null | undefined, ctx: Pick<OrgContext, "expertise" | "products">): Finding[] {
  const bad = (rtw?.confirmed ?? []).filter((c) => !confirmedCapabilityMatches(c, ctx));
  return bad.length ? [f(s, "right_to_win", "warning", `Unconfirmed capability claimed as confirmed: ${bad.slice(0, 3).map((b) => `"${b}"`).join(", ")}. Not found in the organisation context.`, { unconfirmed: bad })] : [];
}

const DIM_KEYS: (keyof OpportunityDims)[] = ["problemSignificance", "commercialPotential", "evidenceOfDemand", "rightToWin", "strategicAlignment", "whyNow"];

export function checkScoreHonesty(
  s: Subject,
  o: { scores: Record<string, unknown> | null; score: number | null; evidence_coverage: number | null; evidence_of_demand: unknown[] },
  weights: OpportunityWeights,
): Finding[] {
  const out: Finding[] = [];
  const raw = o.scores ?? {};
  const dims = Object.fromEntries(DIM_KEYS.map((k) => [k, typeof raw[k] === "number" ? (raw[k] as number) : null])) as unknown as OpportunityDims;
  const recomputed = scoreOpportunity(dims, weights);
  const stored = o.score == null ? null : Number(o.score);
  if (o.evidence_coverage != null && Math.abs(Number(o.evidence_coverage) - recomputed.coverage) > 0.01) {
    out.push(f(s, "score_coverage", "warning", `Evidence coverage ${Number(o.evidence_coverage)} does not match the known score dimensions (${recomputed.coverage}); unknown dimensions may have been imputed.`, { stored: Number(o.evidence_coverage), recomputed: recomputed.coverage }));
  }
  if (stored != null && recomputed.score == null) {
    out.push(f(s, "score_coverage", "warning", "A score is shown although fewer than half of the weighted dimensions are known.", { stored, coverage: recomputed.coverage }));
  } else if (stored != null && recomputed.score != null && Math.abs(stored - recomputed.score) > 1) {
    out.push(f(s, "score_coverage", "warning", `Stored score ${stored} does not match the weighted known dimensions (${recomputed.score}).`, { stored, recomputed: recomputed.score }));
  }
  if ((dims.evidenceOfDemand ?? 0) >= 4 && !(o.evidence_of_demand ?? []).length) {
    out.push(f(s, "score_coverage", "warning", "Evidence-of-demand is scored 4+ without any recorded demand evidence."));
  }
  return out;
}

export const EVIDENCE_KINDS_FOR_VALIDATION = ["customer_feedback", "commercial", "document"];

/** Level 4 / "validated" requires a human validator and recorded validation evidence. */
export function checkValidation(s: Subject, o: { evidence_level: number; status: string; validated_by: string | null }, validationEvidence: number): { findings: Finding[]; downgradeTo: number | null } {
  const claims = o.evidence_level >= 4 || o.status === "validated";
  if (!claims) return { findings: [], downgradeTo: null };
  if (!o.validated_by) {
    return {
      findings: [f(s, "human_validation", "critical", `${o.evidence_level >= 4 ? "Level 4" : "Status \"validated\""} without a recorded human validator.`, { evidence_level: o.evidence_level, status: o.status })],
      downgradeTo: o.evidence_level >= 4 ? 3 : null,
    };
  }
  if (!validationEvidence) {
    return { findings: [f(s, "human_validation", "critical", "Validated by a person, but no customer, commercial or document evidence is recorded.", { evidence_level: o.evidence_level })], downgradeTo: null };
  }
  return { findings: [], downgradeTo: null };
}
