/** Node.js-only start-up work, loaded from src/instrumentation.ts. */
export async function registerNode() {
  if (process.env.SKIP_STARTUP_TASKS === "true") return;
  try {
    const { createDb } = await import("@/lib/db/factory");
    const { seedDefaults } = await import("@/lib/config/seed");
    // Shares the process-wide connection with src/lib/db/client.ts (same global key and options;
    // client.ts is not imported here because it is marked server-only).
    const g = globalThis as unknown as { __marketRadarDb?: Promise<import("@/lib/db/types").Db> };
    g.__marketRadarDb ??= createDb({ url: process.env.DATABASE_URL, pgliteDir: process.env.PGLITE_DIR ?? ".data/pglite" }); // migrates on open
    const db = await g.__marketRadarDb;
    const orgs = (await db.query<{ n: number }>("select count(*)::int as n from organisations")).rows[0].n;
    if (orgs === 0) {
      await seedDefaults(db);
      console.log("[startup] seeded default organisations, sources and watchlists");
    }
    if (process.env.SCHEDULER_MODE === "embedded") {
      const { startSchedulerLoop } = await import("@/lib/pipeline/scheduler");
      const flag = globalThis as unknown as { __marketRadarScheduler?: () => void };
      if (!flag.__marketRadarScheduler) {
        flag.__marketRadarScheduler = startSchedulerLoop(() => g.__marketRadarDb!, 60_000);
        console.log("[startup] embedded scheduler started (SCHEDULER_MODE=embedded). For production prefer `npm run worker` or /api/cron.");
      }
    }
  } catch (e) {
    // Never block the web server from starting; pages show configuration/database errors themselves.
    console.error("[startup] initialisation failed:", e instanceof Error ? e.message : e);
  }
}
