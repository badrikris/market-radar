/**
 * Runs the intelligence pipeline once from the command line.
 * Usage: npm run pipeline:run -- [--kind manual|initial|morning|evening] [--slot <key>] [--pieces feed,value_chain]
 * Without --pieces, every piece that has code runs.
 */
import { runPipeline } from "@/lib/pipeline/runner";
import { parsePieces } from "@/lib/pipeline/pieces";
import { ensureDefaults } from "@/lib/config/coverage";
import { describeDb, openDb, arg } from "./_env";

const KINDS = ["manual", "initial", "morning", "evening"] as const;

async function main() {
  const kind = (arg("kind") ?? "manual") as (typeof KINDS)[number];
  if (!KINDS.includes(kind)) throw new Error(`--kind must be one of ${KINDS.join(", ")}`);
  const piecesArg = arg("pieces")?.trim();
  const pieces = piecesArg ? parsePieces(piecesArg) : undefined;
  if (pieces && !pieces.length) throw new Error("--pieces is empty");
  const db = await openDb({ migrate: true });
  await ensureDefaults(db);
  const now = new Date();
  const slotKey = arg("slot") ?? (kind === "initial" ? "initial" : `cli:${kind}:${now.toISOString()}`);
  console.log(`Running ${kind} pipeline (slot ${slotKey}${pieces ? `, pieces ${pieces.join(", ")}` : ""}) on ${describeDb()}…`);
  const out = await runPipeline(db, { kind, trigger: "cli", slotKey, pieces });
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
