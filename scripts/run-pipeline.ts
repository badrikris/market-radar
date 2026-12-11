/**
 * Runs the intelligence pipeline once from the command line.
 * Usage: npm run pipeline:run -- [--kind manual|initial|morning|evening] [--slot <key>]
 */
import { runPipeline } from "@/lib/pipeline/runner";
import { seedDefaults } from "@/lib/config/seed";
import { describeDb, openDb, arg } from "./_env";

const KINDS = ["manual", "initial", "morning", "evening"] as const;

async function main() {
  const kind = (arg("kind") ?? "manual") as (typeof KINDS)[number];
  if (!KINDS.includes(kind)) throw new Error(`--kind must be one of ${KINDS.join(", ")}`);
  const db = await openDb({ migrate: true });
  if ((await db.query<{ n: number }>("select count(*)::int as n from organisations")).rows[0].n === 0) await seedDefaults(db);
  const now = new Date();
  const slotKey = arg("slot") ?? (kind === "initial" ? "initial" : `cli:${kind}:${now.toISOString()}`);
  console.log(`Running ${kind} pipeline (slot ${slotKey}) on ${describeDb()}…`);
  const out = await runPipeline(db, { kind, trigger: "cli", slotKey });
  console.log(JSON.stringify(out, null, 2));
  if ("runId" in out && out.runId) {
    const r = (await db.query<{ stats: Record<string, unknown>; est_cost_usd: number }>("select stats, est_cost_usd from agent_runs where id = $1", [out.runId])).rows[0];
    if (r) console.log("Stats:", JSON.stringify(r.stats, null, 2));
  }
  await db.close();
  process.exit(out.status === "failed" ? 1 : 0);
}

main().catch((e) => {
  console.error("Pipeline run failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
