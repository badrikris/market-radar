import type { Db } from "@/lib/db/types";
import { getAllSettings, getSetting } from "@/lib/repo/settings";
import { scoreOpportunity, type OpportunityDims } from "@/lib/intel/scoring";
import { checkUrlSyntax } from "@/lib/security/url-safety";
import { saveOpportunityBrief } from "@/lib/pipeline/agents/synthesis";
import { emptyStats } from "@/lib/pipeline/context";
import type { OpportunityBrief } from "@/lib/pipeline/schemas";
import { learn } from "@/lib/feed/service";
import { plain, safeLinks, type CriticChallenge, type OpportunityStatus, type SignalRef } from "./queries";

/** Opportunity workflow: statuses, decisions, evidence, scores. Level 4 / "validated" is human- and admin-governed. */

export const OPPORTUNITY_STATUSES = ["new", "exploring", "validating", "validated", "deferred", "rejected"] as const;
export const VALIDATION_EVIDENCE_KINDS = ["customer_feedback", "commercial"] as const;
export const EVIDENCE_KINDS = ["customer_feedback", "document", "note", "link", "commercial"] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export const SCORE_DIMENSIONS = ["problemSignificance", "commercialPotential", "evidenceOfDemand", "rightToWin", "strategicAlignment", "whyNow"] as const satisfies readonly (keyof OpportunityDims)[];
export type ScoreDimension = (typeof SCORE_DIMENSIONS)[number];

export class OpportunityError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export type StatusCheck = { ok: true } | { ok: false; status: number; reason: string };

/**
 * Pure authorisation rule for status changes (used by the API and tested directly).
 * - Any signed-in user may set new / exploring / validating / deferred / rejected.
 * - Only an administrator may set "validated", and only with at least one customer-feedback or commercial evidence item.
 * - Only an administrator may move an opportunity out of "validated" (it carries evidence level 4).
 */
export function checkStatusChange(input: { role: "admin" | "user"; from: OpportunityStatus; to: string; validationEvidence: number }): StatusCheck {
  if (!(OPPORTUNITY_STATUSES as readonly string[]).includes(input.to)) return { ok: false, status: 400, reason: `Unknown status "${input.to}"` };
  if (input.to === "validated") {
    if (input.role !== "admin") return { ok: false, status: 403, reason: "Only an administrator can mark an opportunity as validated" };
    if (input.validationEvidence < 1) return { ok: false, status: 409, reason: "Validation requires at least one customer feedback or commercial evidence item" };
  }
  if (input.from === "validated" && input.to !== "validated" && input.role !== "admin") {
    return { ok: false, status: 403, reason: "Only an administrator can change the status of a validated opportunity" };
  }
  return { ok: true };
}

/** Evidence level 4 can only be set through validation. Anything else may only be 1–3. */
export function checkEvidenceLevel(input: { role: "admin" | "user"; level: number; status: OpportunityStatus }): StatusCheck {
  if (input.level === 4 && (input.role !== "admin" || input.status !== "validated")) return { ok: false, status: 403, reason: "Evidence level 4 is set only by an administrator validating the opportunity" };
  if (input.level < 1 || input.level > 4) return { ok: false, status: 400, reason: "Evidence level must be between 1 and 4" };
  return { ok: true };
}

interface Actor {
  id: string;
  role: "admin" | "user";
}

async function loadOpp(db: Db, id: string) {
  const o = (await db.query<{ id: string; status: OpportunityStatus; evidence_level: number; scores: Record<string, number | null> }>("select id, status, evidence_level, scores from opportunities where id = $1", [id])).rows[0];
  if (!o) throw new OpportunityError(404, "Opportunity not found");
  return o;
}

async function logOpp(db: Db, userId: string, opportunityId: string, type: string, metadata: Record<string, unknown> = {}, signalId: string | null = null) {
  await db.query("insert into user_interaction_events(user_id, signal_id, opportunity_id, type, metadata) values ($1,$2,$3,$4,$5)", [userId, signalId, opportunityId, type, JSON.stringify(metadata)]);
}

export async function setOpportunityStatus(db: Db, actor: Actor, id: string, to: OpportunityStatus, rationale = "") {
  return db.tx(async (t) => {
    const o = await loadOpp(t, id);
    const ev = (await t.query<{ n: number }>("select count(*)::int as n from opportunity_evidence where opportunity_id = $1 and kind = any($2::text[])", [id, VALIDATION_EVIDENCE_KINDS])).rows[0].n;
    const check = checkStatusChange({ role: actor.role, from: o.status, to, validationEvidence: ev });
    if (!check.ok) throw new OpportunityError(check.status, check.reason);
    if (to === "validated") {
      await t.query("update opportunities set status = 'validated', evidence_level = 4, validated_by = $2, validated_at = now(), updated_at = now() where id = $1", [id, actor.id]);
    } else if (o.status === "validated") {
      // Leaving validation drops level 4: the validation no longer stands.
      await t.query("update opportunities set status = $2, evidence_level = least(evidence_level, 3), validated_by = null, validated_at = null, updated_at = now() where id = $1", [id, to]);
    } else {
      await t.query("update opportunities set status = $2, updated_at = now() where id = $1", [id, to]);
    }
    // Every status change leaves a decision record.
    await t.query(
      "insert into opportunity_decisions(opportunity_id, decision, rationale, from_status, to_status, decided_by) values ($1,$2,$3,$4,$5,$6)",
      [id, `Status changed from ${o.status} to ${to}`, rationale, o.status, to, actor.id],
    );
    await logOpp(t, actor.id, id, "opportunity_status", { from: o.status, to });
    return { status: to, evidence_level: to === "validated" ? 4 : o.status === "validated" ? Math.min(o.evidence_level, 3) : o.evidence_level };
  });
}

export async function recordDecision(db: Db, actor: Actor, id: string, decision: string, rationale: string) {
  const o = await loadOpp(db, id);
  await db.query("insert into opportunity_decisions(opportunity_id, decision, rationale, from_status, to_status, decided_by) values ($1,$2,$3,$4,$4,$5)", [id, decision, rationale, o.status, actor.id]);
  await db.query("update opportunities set updated_at = now() where id = $1", [id]);
}

export async function addEvidence(db: Db, actor: Actor, id: string, input: { kind: EvidenceKind; title: string; content?: string; url?: string | null }) {
  await loadOpp(db, id);
  let url: string | null = null;
  if (input.url && input.url.trim()) {
    const c = checkUrlSyntax(input.url.trim());
    if (!c.ok) throw new OpportunityError(400, `Link rejected: ${c.reason}`);
    url = c.url.toString();
  }
  if (input.kind === "link" && !url) throw new OpportunityError(400, "A link requires a valid URL");
  const r = await db.query<{ id: string }>(
    "insert into opportunity_evidence(opportunity_id, kind, title, content, url, added_by) values ($1,$2,$3,$4,$5,$6) returning id",
    [id, input.kind, input.title.trim(), (input.content ?? "").trim(), url, actor.id],
  );
  await db.query("update opportunities set updated_at = now() where id = $1", [id]);
  await logOpp(db, actor.id, id, "opportunity_evidence", { kind: input.kind });
  return r.rows[0].id;
}

export async function setOpportunitySaved(db: Db, userId: string, id: string, on: boolean) {
  await loadOpp(db, id);
  if (on) await db.query("insert into saved_opportunities(user_id, opportunity_id) values ($1,$2) on conflict do nothing", [userId, id]);
  else await db.query("delete from saved_opportunities where user_id = $1 and opportunity_id = $2", [userId, id]);
  return { saved: on };
}

export async function assignOwner(db: Db, actor: Actor, id: string, ownerId: string | null) {
  await loadOpp(db, id);
  if (ownerId) {
    const u = (await db.query("select 1 from users where id = $1", [ownerId])).rows[0];
    if (!u) throw new OpportunityError(400, "Unknown user");
  }
  await db.query("update opportunities set owner_id = $2, updated_at = now() where id = $1", [id, ownerId]);
  await logOpp(db, actor.id, id, "opportunity_owner", { ownerId });
}

export async function linkSignal(db: Db, actor: Actor, id: string, signalId: string, note?: string | null) {
  await loadOpp(db, id);
  const s = (await db.query("select 1 from market_signals where id = $1", [signalId])).rows[0];
  if (!s) throw new OpportunityError(404, "Signal not found");
  await db.query("insert into opportunity_signals(opportunity_id, signal_id, added_by, note) values ($1,$2,$3,$4) on conflict (opportunity_id, signal_id) do update set note = coalesce(excluded.note, opportunity_signals.note)", [id, signalId, actor.id, note ?? null]);
  await db.query("update market_signals set related_opportunity_ids = (select array(select distinct unnest(related_opportunity_ids || array[$2]::uuid[]))) where id = $1", [signalId, id]);
  await db.query("update opportunities set updated_at = now() where id = $1", [id]);
  await logOpp(db, actor.id, id, "opportunity_link_signal", {}, signalId);
}

/** Sets or clears (null = Unknown) one score dimension, then recomputes the score and evidence coverage. Unknowns are never imputed. */
export async function setScore(db: Db, actor: Actor, id: string, dimension: ScoreDimension, value: number | null) {
  if (!(SCORE_DIMENSIONS as readonly string[]).includes(dimension)) throw new OpportunityError(400, "Unknown score dimension");
  if (value != null && (!Number.isInteger(value) || value < 1 || value > 5)) throw new OpportunityError(400, "Scores are whole numbers from 1 to 5, or Unknown");
  const o = await loadOpp(db, id);
  const dims = Object.fromEntries(SCORE_DIMENSIONS.map((k) => [k, o.scores?.[k] ?? null])) as unknown as OpportunityDims;
  dims[dimension] = value;
  const { score, coverage } = scoreOpportunity(dims, await getSetting(db, "opportunity_weights"));
  await db.query("update opportunities set scores = $2, score = $3, evidence_coverage = $4, updated_at = now() where id = $1", [id, JSON.stringify(dims), score, coverage]);
  await logOpp(db, actor.id, id, "opportunity_score", { dimension, value });
  return { scores: dims, score, coverage };
}

export async function listAssignableUsers(db: Db) {
  return (await db.query<{ id: string; name: string }>("select id, case when name = '' then split_part(email, '@', 1) else name end as name from users order by name limit 500")).rows;
}

/** Text search over signals for linking evidence. Uses the indexed tsvector, with a headline prefix fallback. */
export async function searchSignalsForLink(db: Db, q: string, limit = 12): Promise<SignalRef[]> {
  const query = q.trim().slice(0, 200);
  if (!query) return [];
  const rows = (await db.query<SignalRef>(
    `select id, coalesce(curated_headline, original_headline) as headline, source_url, source_name, publication_date, event_date, category
       from market_signals
      where search @@ websearch_to_tsquery('english', $1) or original_headline ilike '%' || $2 || '%'
      order by ts_rank(search, websearch_to_tsquery('english', $1)) desc, discovered_at desc limit $3`,
    [query, query.replace(/[%_\\]/g, (c) => `\\${c}`), limit],
  )).rows;
  return plain(rows).map(safeLinks);
}

/** Creates a user-originated opportunity from a (possibly AI-drafted, possibly manual) brief. */
export async function createUserOpportunity(db: Db, actor: Actor, brief: OpportunityBrief, signalIds: string[]) {
  const ids = [...new Set([...signalIds, ...brief.supporting_signal_ids])];
  const rows = (await db.query<{ id: string; source_url: string; related_source_urls: { url: string; syndicated?: boolean }[]; category: string }>(
    "select id, source_url, related_source_urls, category from market_signals where id = any($1::uuid[])",
    [ids.filter((x) => /^[0-9a-f-]{36}$/i.test(x))],
  )).rows;
  if (!rows.length) throw new OpportunityError(400, "An opportunity must be linked to at least one existing signal");
  const known = new Set(rows.map((r) => r.id));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const settings = await getAllSettings(db);
  // A user-created opportunity starts as a hypothesis unless the agent draft's evidence supports more; never level 4.
  const id = await saveOpportunityBrief(
    { db, settings, stats: emptyStats() },
    { ...brief, supporting_signal_ids: [...known], matches_existing_opportunity_id: null, evidence_level: Math.min(3, brief.evidence_level || 1) },
    known,
    byId,
    [],
    { origin: "user", userId: actor.id },
  );
  if (!id) throw new OpportunityError(400, "Could not create the opportunity");
  await db.query("update opportunities set owner_id = coalesce(owner_id, $2) where id = $1", [id, actor.id]);
  await db.query(
    "insert into opportunity_decisions(opportunity_id, decision, rationale, to_status, decided_by) values ($1,'Opportunity created',$2,'new',$3)",
    [id, "Created by a product manager from market signals.", actor.id],
  );
  for (const sid of known) {
    await logOpp(db, actor.id, id, "create_opportunity", {}, sid);
    await learn(db, actor.id, sid, "create_opportunity");
  }
  return id;
}

// ───────────────────────── Detail ─────────────────────────

export interface OpportunityDetail {
  id: string;
  name: string;
  customer_problem: string;
  job_to_be_done: string | null;
  why_now: string | null;
  potential_customers: { segment: string; organisations: string[]; buyer_personas: string[] }[];
  existing_alternatives: string | null;
  evidence_of_demand: { type: string; description: string; signal_id?: string | null; url?: string | null }[];
  value_proposition: string | null;
  right_to_win: { confirmed: string[]; assumed: string[] };
  commercial_models: string[];
  commercial_potential: { estimate?: string | null; assumptions?: string[]; calculation?: string | null; revenue_type?: string; label?: string };
  risks: { type: string; description: string }[];
  assumptions: { statement: string; risk: "value" | "usability" | "feasibility" | "viability"; importance: "high" | "medium" | "low"; evidence: "none" | "weak" | "moderate" | "strong" }[];
  validation_plan: { activity: string; tests_assumption: string; success_signal: string }[];
  opportunity_type: string;
  target_customers: string[];
  product_relevance: string[];
  status: OpportunityStatus;
  evidence_level: 1 | 2 | 3 | 4;
  scores: Record<string, number | null>;
  score: number | null;
  evidence_coverage: number;
  critic: CriticChallenge | null;
  origin: "agent" | "user";
  owner_id: string | null;
  owner_name: string | null;
  validated_by_name: string | null;
  validated_at: string | null;
  created_at: string;
  updated_at: string;
  saved: boolean;
  signals: (SignalRef & { note: string | null; added_by_name: string | null })[];
  evidence: { id: string; kind: EvidenceKind; title: string; content: string; url: string | null; added_by_name: string | null; created_at: string }[];
  decisions: { id: string; decision: string; rationale: string; from_status: string | null; to_status: string | null; decided_by_name: string | null; created_at: string }[];
}

export async function getOpportunityDetail(db: Db, userId: string, id: string): Promise<OpportunityDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const o = (await db.query<OpportunityDetail>(
    `select o.*, o.score::float8 as score, o.evidence_coverage::float8 as evidence_coverage, ow.name as owner_name, vb.name as validated_by_name,
            exists(select 1 from saved_opportunities so where so.opportunity_id = o.id and so.user_id = $2) as saved
       from opportunities o left join users ow on ow.id = o.owner_id left join users vb on vb.id = o.validated_by
      where o.id = $1`,
    [id, userId],
  )).rows[0];
  if (!o) return null;
  const signals = (await db.query<OpportunityDetail["signals"][number]>(
    `select s.id, coalesce(s.curated_headline, s.original_headline) as headline, s.source_url, s.source_name, s.publication_date, s.event_date, s.category,
            os.note, u.name as added_by_name
       from opportunity_signals os join market_signals s on s.id = os.signal_id left join users u on u.id = os.added_by
      where os.opportunity_id = $1 order by coalesce(s.event_date, s.publication_date, s.discovered_at) desc`,
    [id],
  )).rows;
  const evidence = (await db.query<OpportunityDetail["evidence"][number]>(
    "select e.id, e.kind, e.title, e.content, e.url, u.name as added_by_name, e.created_at from opportunity_evidence e left join users u on u.id = e.added_by where e.opportunity_id = $1 order by e.created_at desc",
    [id],
  )).rows;
  const decisions = (await db.query<OpportunityDetail["decisions"][number]>(
    "select d.id, d.decision, d.rationale, d.from_status, d.to_status, u.name as decided_by_name, d.created_at from opportunity_decisions d left join users u on u.id = d.decided_by where d.opportunity_id = $1 order by d.created_at desc",
    [id],
  )).rows;
  const { owner_id, ...rest } = plain(o) as OpportunityDetail & Record<string, unknown>;
  delete (rest as Record<string, unknown>).created_by;
  delete (rest as Record<string, unknown>).validated_by;
  return {
    ...rest,
    owner_id,
    right_to_win: { confirmed: o.right_to_win?.confirmed ?? [], assumed: o.right_to_win?.assumed ?? [] },
    signals: plain(signals).map(safeLinks),
    evidence: plain(evidence).map(safeLinks),
    decisions: plain(decisions),
  } as OpportunityDetail;
}
