/**
 * Runs one scheduler tick and exits. Used by external schedulers that start a fresh process for each
 * tick (the GitHub Actions workflow in .github/workflows/scheduled-runs.yml, a system crontab, etc.).
 *
 * It does exactly what /api/cron does, but outside the web server, so a run is not cut off by a
 * serverless function time limit (Vercel Hobby stops functions after 300 seconds).
 *
 * Usage: npm run scheduler:tick
 * Exit code: 0 when the tick ran a slot or had nothing to do, 1 when the run failed.
 */
import { seedDefaults } from "@/lib/config/seed";
import { getSetting } from "@/lib/repo/settings";
import { schedulerTick } from "@/lib/pipeline/scheduler";
import { describeDb, openDb } from "./_env";

async function main() {
  const db = await openDb({ migrate: true });
  if ((await db.query<{ n: number }>("select count(*)::int as n from organisations")).rows[0].n === 0) await seedDefaults(db);
  console.log(`[tick] ${new Date().toISOString()} database: ${describeDb()}`);
  const out = await schedulerTick(db);
  console.log(`[tick] ${JSON.stringify(out)}`);
  if (out.status === "idle" && out.reason === "schedule disabled") {
    const s = await getSetting(db, "schedule");
    console.log(
      `[tick] Automatic runs are off. Turn them on in Settings → Agent schedule (currently ${s.runs.map((r) => r.time).join(" and ")} ${s.timezone}).`,
    );
  }
  await db.close();
  process.exit(out.status === "failed" ? 1 : 0);
}

main().catch((e) => {
  console.error("[tick] failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
