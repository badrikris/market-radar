import { route } from "@/lib/api";
import { liveRun } from "@/lib/admin/billing";
import { isUuid } from "@/lib/admin/service";

export const dynamic = "force-dynamic";

/** Live progress and log lines for the active (or a given) run. ?run=<id>&after=<last event id>. */
export const GET = route(async ({ db, req }) => {
  const sp = req.nextUrl.searchParams;
  const runId = sp.get("run");
  return liveRun(db, { runId: runId && isUuid(runId) ? runId : null, after: Number(sp.get("after") ?? 0) || 0 });
}, { admin: true });
