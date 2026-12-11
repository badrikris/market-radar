import { route, HttpError } from "@/lib/api";
import { getEvalRun } from "@/lib/eval";

export const dynamic = "force-dynamic";

const SEVERITIES = new Set(["info", "warning", "critical"]);
const SUBJECTS = new Set(["insight", "opportunity", "threat", "signal", "feed"]);

/** Findings of one evaluation run, optionally filtered by ?severity= and ?subject=. */
export const GET = route<{ id: string }>(async ({ db, params, req }) => {
  const sp = req.nextUrl.searchParams;
  const severity = sp.get("severity");
  const subject = sp.get("subject");
  const out = await getEvalRun(db, params.id, {
    severity: severity && SEVERITIES.has(severity) ? (severity as "info" | "warning" | "critical") : undefined,
    subjectType: subject && SUBJECTS.has(subject) ? (subject as "insight" | "opportunity" | "threat" | "signal" | "feed") : undefined,
  });
  if (!out) throw new HttpError(404, "Evaluation not found");
  return out;
}, { admin: true });
