import type { Db } from "@/lib/db/types";
import type { AllSettings } from "@/lib/repo/settings";
import {
  allowedUrlsFor, checkCommercialEstimate, checkConfidence, checkDates, checkEvidenceLevel, checkGeneric, checkLinks, checkProblemFraming,
  checkQuotes, checkRightToWin, checkRiskCoverage, checkScoreHonesty, checkSoWhat, checkSourceUrls, checkSupport, checkValidation,
  checkValidationPlan, corpusFor, evidenceCap, EVIDENCE_KINDS_FOR_VALIDATION, isSpecific, stringsOf, type SignalRef,
} from "./checks";
import type { Finding } from "./types";

export interface InsightRow {
  id: string; briefing_id: string | null; title: string; explanation: string; why_now: string | null; supporting_signal_ids: string[];
  affected_customers: string | null; implications: string | null; framework: Record<string, unknown>; evidence_level: number; confidence: string;
  recommended_investigation: string | null; challenge: { speculative?: boolean } | null; status: string;
}
export interface ThreatRow {
  id: string; briefing_id: string | null; title: string; description: string; supporting_signal_ids: string[]; potential_impact: string | null;
  evidence_level: number; confidence: string; recommended_investigation: string | null; status: string;
}
export interface OpportunityRow {
  id: string; name: string; customer_problem: string; job_to_be_done: string | null; why_now: string | null; value_proposition: string | null;
  existing_alternatives: string | null; evidence_of_demand: unknown[]; right_to_win: { confirmed?: string[]; assumed?: string[] }; commercial_potential: { estimate?: string | null; assumptions?: string[] };
  assumptions: { statement?: string; risk?: string; importance?: string; evidence?: string }[]; validation_plan: { activity?: string; tests_assumption?: string; success_signal?: string }[];
  status: string; evidence_level: number; scores: Record<string, unknown>; score: number | null; evidence_coverage: number | null; origin: string;
  validated_by: string | null; critic: { speculative?: boolean } | null; signal_ids: string[]; evidence_count: number; validation_evidence: number;
  evidence_texts: string[]; evidence_urls: (string | null)[];
}

export interface ValidityResult {
  findings: Finding[];
  checked: { insights: number; opportunities: number; threats: number };
  passed: number;
  clean: number;
  actions: { retracted: number; downgraded: number };
  /** Items to prefer when sampling for the judge. */
  insights: InsightRow[];
  threats: ThreatRow[];
  opportunities: OpportunityRow[];
  signals: Map<string, SignalRef>;
}

export async function loadSignalRefs(db: Db, ids: string[]): Promise<Map<string, SignalRef>> {
  const uniq = [...new Set(ids)].filter((i) => /^[0-9a-f-]{36}$/i.test(i));
  const map = new Map<string, SignalRef>();
  if (!uniq.length) return map;
  const rows = (await db.query<{ id: string; event_id: string; headline: string; factual_summary: string; source_url: string | null; related_source_urls: { url: string; syndicated?: boolean }[]; publication_date: string | null; event_date: string | null }>(
    `select id, event_id, coalesce(curated_headline, original_headline) as headline, factual_summary, source_url, related_source_urls, publication_date, event_date
       from market_signals where id = any($1::uuid[])`, [uniq])).rows;
  const events = [...new Set(rows.map((r) => r.event_id))];
  const arts = events.length
    ? (await db.query<{ event_id: string; url: string; canonical_url: string; title: string; description: string; content_text: string }>(
      "select event_id, url, canonical_url, title, description, left(content_text, 20000) as content_text from articles where event_id = any($1::uuid[])", [events])).rows
    : [];
  for (const r of rows) {
    const a = arts.filter((x) => x.event_id === r.event_id);
    map.set(r.id, {
      id: r.id, eventId: r.event_id, headline: r.headline, factualSummary: r.factual_summary, sourceUrl: r.source_url, relatedSourceUrls: r.related_source_urls ?? [],
      publicationDate: r.publication_date ? new Date(r.publication_date).toISOString() : null, eventDate: r.event_date ? new Date(r.event_date).toISOString() : null,
      articleTexts: a.flatMap((x) => [x.title, x.description, x.content_text]).filter(Boolean), articleUrls: a.flatMap((x) => [x.url, x.canonical_url]),
    });
  }
  return map;
}

const LOOKBACK_DAYS = 45;

export async function runValidityChecks(db: Db, settings: AllSettings, now: Date): Promise<ValidityResult> {
  const since = new Date(now.getTime() - LOOKBACK_DAYS * 86_400_000).toISOString();
  const insights = (await db.query<InsightRow>(
    `select id, briefing_id, title, explanation, why_now, supporting_signal_ids, affected_customers, implications, framework, evidence_level, confidence,
            recommended_investigation, challenge, status
       from insights where status = 'active' and updated_at >= $1 order by updated_at desc limit 300`, [since])).rows;
  const threats = (await db.query<ThreatRow>(
    `select id, briefing_id, title, description, supporting_signal_ids, potential_impact, evidence_level, confidence, recommended_investigation, status
       from threats where status = 'active' and updated_at >= $1 order by updated_at desc limit 300`, [since])).rows;
  const opportunities = (await db.query<OpportunityRow>(
    `select o.id, o.name, o.customer_problem, o.job_to_be_done, o.why_now, o.value_proposition, o.existing_alternatives, o.evidence_of_demand, o.right_to_win,
            o.commercial_potential, o.assumptions, o.validation_plan, o.status, o.evidence_level, o.scores, o.score, o.evidence_coverage, o.origin, o.validated_by, o.critic,
            coalesce((select array_agg(signal_id) from opportunity_signals where opportunity_id = o.id), '{}') as signal_ids,
            (select count(*)::int from opportunity_evidence where opportunity_id = o.id) as evidence_count,
            (select count(*)::int from opportunity_evidence where opportunity_id = o.id and kind = any($2::text[])) as validation_evidence,
            coalesce((select array_agg(title || ' ' || content) from opportunity_evidence where opportunity_id = o.id), '{}') as evidence_texts,
            coalesce((select array_agg(url) from opportunity_evidence where opportunity_id = o.id and url is not null), '{}') as evidence_urls
       from opportunities o where o.status <> 'rejected' and (o.updated_at >= $1 or o.status = 'validated' or o.evidence_level = 4)
      order by o.updated_at desc limit 300`, [since, EVIDENCE_KINDS_FOR_VALIDATION])).rows;

  const signals = await loadSignalRefs(db, [...insights.flatMap((i) => i.supporting_signal_ids), ...threats.flatMap((t) => t.supporting_signal_ids), ...opportunities.flatMap((o) => o.signal_ids)]);
  const findings: Finding[] = [];
  const actions = { retracted: 0, downgraded: 0 };
  let passed = 0, clean = 0;
  const tally = (fs: Finding[]) => {
    if (!fs.some((x) => x.severity === "critical")) passed++;
    if (!fs.some((x) => x.severity !== "info")) clean++;
    findings.push(...fs);
  };

  for (const ins of insights) {
    const s = { type: "insight" as const, id: ins.id };
    const fs: Finding[] = [];
    const sup = checkSupport(s, ins.supporting_signal_ids, signals);
    fs.push(...sup.findings);
    const texts = stringsOf([ins.title, ins.explanation, ins.why_now, ins.affected_customers, ins.implications, ins.framework, ins.recommended_investigation]);
    if (sup.unsupported) {
      await db.query("update insights set status = 'retracted', updated_at = now() where id = $1 and status = 'active'", [ins.id]);
      actions.retracted++;
      fs.push({ subjectType: "insight", subjectId: ins.id, check: "evaluator_action", severity: "warning", message: "Retracted by the evaluator: the insight has no existing supporting signal.", details: { action: "retracted" } });
    } else {
      fs.push(...checkSourceUrls(s, sup.signals));
      const lvl = checkEvidenceLevel(s, ins.evidence_level, sup.signals);
      fs.push(...lvl.findings);
      if (lvl.cappedTo != null) {
        await db.query("update insights set evidence_level = $2, updated_at = now() where id = $1 and evidence_level > $2", [ins.id, lvl.cappedTo]);
        actions.downgraded++;
        fs.push({ subjectType: "insight", subjectId: ins.id, check: "evaluator_action", severity: "warning", message: `Evidence level downgraded by the evaluator from ${ins.evidence_level} to ${lvl.cappedTo}.`, details: { action: "downgraded", from: ins.evidence_level, to: lvl.cappedTo } });
      }
      fs.push(...checkDates(s, sup.signals, new Date(now)));
      fs.push(...checkQuotes(s, texts, corpusFor(sup.signals)));
      fs.push(...checkLinks(s, texts, allowedUrlsFor(sup.signals)));
    }
    fs.push(...checkConfidence(s, ins.evidence_level, ins.confidence, !!ins.challenge?.speculative));
    fs.push(...checkGeneric(s, [ins.title, ins.explanation, ins.why_now ?? "", ins.implications ?? ""]));
    fs.push(...checkSoWhat(s, ins.framework));
    if (!isSpecific(ins.recommended_investigation, 4)) fs.push({ subjectType: "insight", subjectId: ins.id, check: "actionability", severity: "info", message: "Recommended investigation is missing or not specific." });
    tally(fs);
  }

  for (const th of threats) {
    const s = { type: "threat" as const, id: th.id };
    const fs: Finding[] = [];
    const sup = checkSupport(s, th.supporting_signal_ids, signals);
    fs.push(...sup.findings);
    if (!sup.unsupported) {
      const texts = stringsOf([th.title, th.description, th.potential_impact, th.recommended_investigation]);
      fs.push(...checkSourceUrls(s, sup.signals));
      const lvl = checkEvidenceLevel(s, th.evidence_level, sup.signals);
      fs.push(...lvl.findings);
      if (lvl.cappedTo != null) {
        await db.query("update threats set evidence_level = $2, updated_at = now() where id = $1 and evidence_level > $2", [th.id, lvl.cappedTo]);
        actions.downgraded++;
        fs.push({ subjectType: "threat", subjectId: th.id, check: "evaluator_action", severity: "warning", message: `Evidence level downgraded by the evaluator from ${th.evidence_level} to ${lvl.cappedTo}.`, details: { action: "downgraded", from: th.evidence_level, to: lvl.cappedTo } });
      }
      fs.push(...checkDates(s, sup.signals, now));
      fs.push(...checkQuotes(s, texts, corpusFor(sup.signals)));
      fs.push(...checkLinks(s, texts, allowedUrlsFor(sup.signals)));
    }
    fs.push(...checkConfidence(s, th.evidence_level, th.confidence, false));
    fs.push(...checkGeneric(s, [th.title, th.description, th.potential_impact ?? ""]));
    if (!isSpecific(th.potential_impact)) fs.push({ subjectType: "threat", subjectId: th.id, check: "so_what_completeness", severity: "info", message: "Potential impact is missing or not specific." });
    if (!isSpecific(th.recommended_investigation, 4)) fs.push({ subjectType: "threat", subjectId: th.id, check: "actionability", severity: "info", message: "Recommended investigation is missing or not specific." });
    tally(fs);
  }

  const org = settings.org_context;
  for (const o of opportunities) {
    const s = { type: "opportunity" as const, id: o.id };
    const fs: Finding[] = [];
    const sup = checkSupport(s, o.signal_ids, signals);
    // A user-created opportunity may legitimately start from customer evidence instead of market signals.
    if (sup.unsupported && (o.origin === "user" || o.evidence_count > 0)) fs.push(...sup.findings.map((x) => ({ ...x, severity: "warning" as const })));
    else fs.push(...sup.findings);
    const texts = stringsOf([o.name, o.customer_problem, o.job_to_be_done, o.why_now, o.value_proposition, o.existing_alternatives, o.commercial_potential, o.evidence_of_demand]);
    const val = checkValidation(s, o, o.validation_evidence);
    fs.push(...val.findings);
    let level = o.evidence_level;
    if (val.downgradeTo != null) {
      const to = Math.min(val.downgradeTo, sup.signals.length ? evidenceCap(sup.signals).cap : 1);
      await db.query("update opportunities set evidence_level = $2, updated_at = now() where id = $1 and evidence_level = 4 and validated_by is null", [o.id, to]);
      actions.downgraded++;
      level = to;
      fs.push({ subjectType: "opportunity", subjectId: o.id, check: "evaluator_action", severity: "warning", message: `Evidence level downgraded by the evaluator from 4 to ${to}: no human validation is recorded.`, details: { action: "downgraded", from: 4, to } });
    }
    if (!sup.unsupported) {
      fs.push(...checkSourceUrls(s, sup.signals));
      if (level < 4) {
        const lvl = checkEvidenceLevel(s, level, sup.signals);
        // Human-added evidence can justify a higher level than signals alone: only act when there is none.
        const certain = o.origin === "agent" && o.evidence_count === 0;
        fs.push(...lvl.findings.map((x) => (certain ? x : { ...x, severity: "warning" as const })));
        if (lvl.cappedTo != null && certain) {
          await db.query("update opportunities set evidence_level = $2, updated_at = now() where id = $1 and evidence_level > $2 and evidence_level < 4", [o.id, lvl.cappedTo]);
          actions.downgraded++;
          fs.push({ subjectType: "opportunity", subjectId: o.id, check: "evaluator_action", severity: "warning", message: `Evidence level downgraded by the evaluator from ${level} to ${lvl.cappedTo}.`, details: { action: "downgraded", from: level, to: lvl.cappedTo } });
        }
      }
      fs.push(...checkDates(s, sup.signals, now));
    }
    fs.push(...checkQuotes(s, texts, corpusFor(sup.signals, o.evidence_texts)));
    fs.push(...checkLinks(s, texts, allowedUrlsFor(sup.signals, o.evidence_urls)));
    fs.push(...checkConfidence(s, level, null, !!o.critic?.speculative));
    fs.push(...checkGeneric(s, [o.name, o.customer_problem, o.value_proposition ?? "", o.why_now ?? ""]));
    fs.push(...checkProblemFraming(s, o));
    fs.push(...checkRiskCoverage(s, o.assumptions ?? []));
    fs.push(...checkValidationPlan(s, o.assumptions ?? [], o.validation_plan ?? []));
    fs.push(...checkCommercialEstimate(s, o.commercial_potential));
    fs.push(...checkRightToWin(s, o.right_to_win, org));
    fs.push(...checkScoreHonesty(s, o, settings.opportunity_weights));
    tally(fs);
  }

  return {
    findings, checked: { insights: insights.length, opportunities: opportunities.length, threats: threats.length }, passed, clean, actions,
    insights, threats, opportunities, signals,
  };
}
