import { after } from "next/server";
import { route } from "@/lib/api";
import { getAllSettings } from "@/lib/repo/settings";
import { resolveAi } from "@/lib/ai/gateway";
import { createEvalRun, evaluateNow, getEvalOverview } from "@/lib/eval";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Latest evaluation runs with summaries (aggregate only; no per-user reading data). */
export const GET = route(async ({ db }) => {
  const settings = await getAllSettings(db);
  const ai = resolveAi(settings.ai).status;
  return { ...(await getEvalOverview(db)), aiConfigured: ai.configured, enabled: settings.evaluation.enabled };
}, { admin: true });

/** Run an evaluation on demand. The work continues after the response is sent. */
export const POST = route(async ({ db, user }) => {
  const running = (await db.query("select 1 from eval_runs where status = 'running' and created_at > now() - interval '15 minutes'")).rows.length;
  if (running) return Response.json({ error: "An evaluation is already running" }, { status: 409 });
  const evalRunId = await createEvalRun(db, { kind: "manual", createdBy: user.id });
  after(async () => {
    await evaluateNow(db, { evalRunId, createdBy: user.id }).catch((e) => console.error("[evals]", (e as Error).message));
  });
  return { started: true, evalRunId };
}, { admin: true });
