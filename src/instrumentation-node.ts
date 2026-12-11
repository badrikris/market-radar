/** Node.js-only start-up work, loaded from src/instrumentation.ts. */
export async function registerNode() {
  if (process.env.SKIP_STARTUP_TASKS === "true") return;
  try {
    const { createDb, dbOptionsFromEnv } = await import("@/lib/db/factory");
    const { ensureDefaults } = await import("@/lib/config/coverage");
    // Shares the process-wide connection with src/lib/db/client.ts (same global key and options;
    // client.ts is not imported here because it is marked server-only).
    const g = globalThis as unknown as { __marketRadarDb?: Promise<import("@/lib/db/types").Db> };
    g.__marketRadarDb ??= createDb(dbOptionsFromEnv()); // migrates on open
    const db = await g.__marketRadarDb;
    // Seeds an empty database and applies the current coverage profile once (see src/lib/config/coverage.ts).
    await ensureDefaults(db, (m) => console.log(`[startup] ${m}`));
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
