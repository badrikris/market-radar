/**
 * Next.js start-up hook (Node.js runtime only).
 *
 * 1. Applies pending database migrations and seeds the default watchlist/sources on an empty database.
 * 2. Scheduler, selected by SCHEDULER_MODE:
 *    - "worker" (default, recommended for production): run `npm run worker` as a separate long-running process.
 *    - "cron": an external scheduler (Vercel Cron, Supabase pg_cron, GitHub Actions…) calls GET /api/cron
 *      every 5–15 minutes with `Authorization: Bearer $CRON_SECRET`.
 *    - "embedded": the web server itself ticks the scheduler every 60s. Convenient for a single
 *      always-on server or local development; not suitable for serverless hosting, where instances sleep.
 *    All three are safe together: slot claiming and the Postgres lease lock prevent duplicate runs.
 */
export async function register() {
  // The condition must be inline so the edge bundle drops the Node-only import.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { registerNode } = await import("./instrumentation-node");
    await registerNode();
  }
}
