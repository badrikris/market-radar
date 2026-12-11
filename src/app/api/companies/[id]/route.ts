import { HttpError, route } from "@/lib/api";
import { getCompanyIntel } from "@/lib/intel/queries";
import { assertUuid } from "../../opportunities/_shared";

export const dynamic = "force-dynamic";

/** Company intelligence: timeline, product/financial/partnership signals, themes, related opportunities, follow state. */
export const GET = route<{ id: string }>(async ({ db, user, params }) => {
  const c = await getCompanyIntel(db, user.id, assertUuid(params.id));
  if (!c) throw new HttpError(404, "Organisation not found");
  return c;
});
