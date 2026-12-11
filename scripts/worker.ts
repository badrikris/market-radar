/**
 * Long-running scheduler worker (recommended for production alongside the web app).
 * Checks every 60 seconds whether a scheduled run (07:00 / 18:00 in the configured time zone) is due;
 * missed runs inside the grace window are caught up, and the Postgres lease lock prevents duplicates
 * even if several workers or the /api/cron endpoint run at the same time.
 *
 * Usage: npm run worker   (SCHEDULER_INTERVAL_MS overrides the tick interval)
 */
import { seedDefaults } from "@/lib/config/seed";
import { startSchedulerLoop } from "@/lib/pipeline/scheduler";
import type { Db } from "@/lib/db/types";
import { describeDb, openDb } from "./_env";

async function main() {
  const db: Db = await openDb({ migrate: true });
  const orgs = (await db.query<{ n: number }>("select count(*)::int as n from organisations")).rows[0].n;
  if (orgs === 0) {
    await seedDefaults(db);
    console.log("[worker] seeded default watchlist and sources");
  }
  const interval = Number(process.env.SCHEDULER_INTERVAL_MS ?? 60_000);
  console.log(`[worker] started (pid ${process.pid}); database: ${describeDb()}; tick every ${Math.round(interval / 1000)}s`);
  const stop = startSchedulerLoop(async () => db, interval, (m) => console.log(new Date().toISOString(), m));

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[worker] ${signal} received, stopping scheduler`);
    stop();
    // A run in progress keeps its heartbeat; if the process exits mid-run the stale-heartbeat rule retries the slot.
    const timer = setTimeout(() => process.exit(0), 10_000);
    timer.unref();
    try {
      await db.close();
    } finally {
      process.exit(0);
    }
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((e) => {
  console.error("[worker] failed to start:", e instanceof Error ? e.message : e);
  process.exit(1);
});
