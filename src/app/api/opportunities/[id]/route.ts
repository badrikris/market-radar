import { HttpError, route } from "@/lib/api";
import { getOpportunityDetail } from "@/lib/intel/opportunities";
import { assertUuid } from "../_shared";

export const dynamic = "force-dynamic";

/** Full opportunity brief with linked signals, evidence and decisions. */
export const GET = route<{ id: string }>(async ({ db, user, params }) => {
  const o = await getOpportunityDetail(db, user.id, assertUuid(params.id));
  if (!o) throw new HttpError(404, "Opportunity not found");
  return o;
});
