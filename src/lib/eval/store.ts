/** Read models for the admin evaluations API. Only aggregate feed data is ever returned. */
import type { Db } from "@/lib/db/types";
import { safeExternalHref } from "@/lib/security/url-safety";
import type { EvalSummary, Severity, SubjectType } from "./types";

export interface EvalRunView {
  id: string;
  runId: string | null;
  briefingId: string | null;
  kind: "pipeline" | "manual";
  status: string;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
  summary: Partial<EvalSummary>;
}

export interface FindingView {
  id: string;
  subjectType: SubjectType;
  subjectId: string | null;
  subjectTitle: string | null;
  /** External source link (already passed through safeExternalHref), when the subject has one. */
  sourceHref: string | null;
  check: string;
  severity: Severity;
  score: number | null;
  message: string;
  details: Record<string, unknown>;
  createdAt: string;
}

type RunRow = { id: string; run_id: string | null; briefing_id: string | null; kind: "pipeline" | "manual"; status: string; error: string | null; created_at: string; finished_at: string | null; summary: Partial<EvalSummary> };
const toRun = (r: RunRow): EvalRunView => ({
  id: r.id, runId: r.run_id, briefingId: r.briefing_id, kind: r.kind, status: r.status, error: r.error,
  createdAt: new Date(r.created_at).toISOString(), finishedAt: r.finished_at ? new Date(r.finished_at).toISOString() : null, summary: r.summary ?? {},
});
const RUN_COLS = "id, run_id, briefing_id, kind, status, error, created_at, finished_at, summary";

export async function listEvalRuns(db: Db, limit = 10): Promise<EvalRunView[]> {
  return (await db.query<RunRow>(`select ${RUN_COLS} from eval_runs order by created_at desc limit $1`, [limit])).rows.map(toRun);
}

export async function getEvalOverview(db: Db) {
  const runs = await listEvalRuns(db, 10);
  const latest = runs.find((r) => r.status !== "running") ?? null;
  const running = runs.some((r) => r.status === "running");
  const bySubject = latest
    ? (await db.query<{ subject_type: SubjectType; severity: Severity; n: number }>(
      "select subject_type, severity, count(*)::int as n from eval_findings where eval_run_id = $1 group by subject_type, severity", [latest.id])).rows
    : [];
  return { runs, latest, running, findingCounts: bySubject.map((r) => ({ subjectType: r.subject_type, severity: r.severity, count: Number(r.n) })) };
}

export async function getEvalRun(db: Db, id: string, filters: { severity?: Severity; subjectType?: SubjectType } = {}): Promise<{ run: EvalRunView; findings: FindingView[] } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const run = (await db.query<RunRow>(`select ${RUN_COLS} from eval_runs where id = $1`, [id])).rows[0];
  if (!run) return null;
  const rows = (await db.query<{ id: string; subject_type: SubjectType; subject_id: string | null; check_name: string; severity: Severity; score: number | null; message: string; details: Record<string, unknown>; created_at: string; title: string | null; href: string | null }>(
    `select f.id, f.subject_type, f.subject_id, f.check_name, f.severity, f.score, f.message, f.details, f.created_at,
            case f.subject_type
              when 'insight' then (select title from insights where id = f.subject_id)
              when 'threat' then (select title from threats where id = f.subject_id)
              when 'opportunity' then (select name from opportunities where id = f.subject_id)
              when 'signal' then (select coalesce(curated_headline, original_headline) from market_signals where id = f.subject_id)
            end as title,
            case f.subject_type
              when 'signal' then (select source_url from market_signals where id = f.subject_id)
              when 'insight' then (select s.source_url from insights i join market_signals s on s.id = i.supporting_signal_ids[1] where i.id = f.subject_id)
              when 'threat' then (select s.source_url from threats t join market_signals s on s.id = t.supporting_signal_ids[1] where t.id = f.subject_id)
              when 'opportunity' then (select s.source_url from opportunity_signals os join market_signals s on s.id = os.signal_id where os.opportunity_id = f.subject_id order by os.created_at limit 1)
            end as href
       from eval_findings f
      where f.eval_run_id = $1 and ($2::text is null or f.severity = $2) and ($3::text is null or f.subject_type = $3)
      order by case f.severity when 'critical' then 0 when 'warning' then 1 else 2 end, f.subject_type, f.created_at
      limit 1000`,
    [id, filters.severity ?? null, filters.subjectType ?? null])).rows;
  return {
    run: toRun(run),
    findings: rows.map((r) => ({
      id: r.id, subjectType: r.subject_type, subjectId: r.subject_id, subjectTitle: r.title, sourceHref: safeExternalHref(r.href), check: r.check_name,
      severity: r.severity, score: r.score == null ? null : Number(r.score), message: r.message, details: r.details ?? {}, createdAt: new Date(r.created_at).toISOString(),
    })),
  };
}
