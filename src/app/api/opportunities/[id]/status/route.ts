import { z } from "zod";
import { body, route } from "@/lib/api";
import { OPPORTUNITY_STATUSES, setOpportunityStatus } from "@/lib/intel/opportunities";
import { assertUuid, guard } from "../../_shared";

export const dynamic = "force-dynamic";

/** Status change. "validated" is admin-only and needs customer/commercial evidence; always writes a decision record. */
export const POST = route<{ id: string }>(async ({ req, db, user, params }) => {
  const { status, rationale } = await body(req, z.object({ status: z.enum(OPPORTUNITY_STATUSES), rationale: z.string().max(4000).default("") }));
  return guard(() => setOpportunityStatus(db, user, assertUuid(params.id), status, rationale));
});
