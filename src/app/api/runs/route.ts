import { after } from "next/server";
import { route } from "@/lib/api";
import { runPipeline } from "@/lib/pipeline/runner";

export const dynamic = "force-dynamic";
export const maxDuration = 800;

/** Recent runs for the operations drawer. */
export const GET = route(async ({ db }) => {
  const runs = (await db.query("select id, slot_key, kind, trigger, status, attempt, started_at, finished_at, stats, est_tokens, est_cost_usd, error from agent_runs order by created_at desc limit 30")).rows;
  return { runs };
}, { admin: true });

/** "Run now": administrators only. The run continues after the response is sent. */
export const POST = route(async ({ db, user }) => {
  const running = (await db.query("select 1 from agent_runs where status = 'running' and heartbeat_at > now() - interval '15 minutes'")).rows.length;
  if (running) return Response.json({ error: "A run is already in progress" }, { status: 409 });
  const slotKey = `manual:${new Date().toISOString()}`;
  after(async () => {
    await runPipeline(db, { kind: "manual", trigger: "manual", slotKey, triggeredBy: user.id });
  });
  return { started: true, slotKey };
}, { admin: true });
