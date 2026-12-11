import { after } from "next/server";
import { route } from "@/lib/api";
import { runPipeline } from "@/lib/pipeline/runner";
import { dispatchGithubRun, explainDispatchError, githubDispatchConfig, pipelineRunner } from "@/lib/pipeline/dispatch";

export const dynamic = "force-dynamic";
// 300 s is the most Vercel's free (Hobby) plan allows. Longer runs: PIPELINE_RUNNER=github (see dispatch.ts).
export const maxDuration = 300;

/** Recent runs for the operations drawer. */
export const GET = route(async ({ db }) => {
  const runs = (await db.query("select id, slot_key, kind, trigger, status, attempt, started_at, finished_at, stats, est_tokens, est_cost_usd, error from agent_runs order by created_at desc limit 30")).rows;
  return { runs };
}, { admin: true });

/** "Run now": administrators only. The run continues after the response is sent, here or on GitHub Actions. */
export const POST = route(async ({ db, user }) => {
  const running = (await db.query("select 1 from agent_runs where status = 'running' and heartbeat_at > now() - interval '15 minutes'")).rows.length;
  if (running) return Response.json({ error: "A run is already in progress" }, { status: 409 });
  const slotKey = `manual:${new Date().toISOString()}`;
  if (pipelineRunner() === "github") {
    const cfg = githubDispatchConfig();
    if ("missing" in cfg) return Response.json({ error: `Run now is set to use GitHub Actions, but ${cfg.missing} is not set` }, { status: 503 });
    try {
      await dispatchGithubRun(cfg, { kind: "manual", slot: slotKey });
    } catch (e) {
      console.error("[runs]", e instanceof Error ? e.message : e);
      // Administrators only: the message names the cause and fix, and never includes the token.
      return Response.json({ error: explainDispatchError(e, cfg) }, { status: 502 });
    }
    return { started: true, slotKey, runner: "github", message: "Run queued. It starts in about a minute." };
  }
  after(async () => {
    await runPipeline(db, { kind: "manual", trigger: "manual", slotKey, triggeredBy: user.id });
  });
  return { started: true, slotKey, runner: "inline" };
}, { admin: true });
