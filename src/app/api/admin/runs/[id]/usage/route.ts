import { HttpError, route } from "@/lib/api";
import { runUsage } from "@/lib/admin/billing";
import { isUuid } from "@/lib/admin/service";

export const dynamic = "force-dynamic";

/** Cost breakdown for one run by model, stage and agent, plus web search calls. */
export const GET = route<{ id: string }>(async ({ db, params }) => {
  if (!isUuid(params.id)) throw new HttpError(404, "Run not found");
  return runUsage(db, params.id);
}, { admin: true });
