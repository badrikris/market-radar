import { z } from "zod";
import { body, route } from "@/lib/api";
import { setOpportunitySaved } from "@/lib/intel/opportunities";
import { assertUuid, guard } from "../../_shared";

export const dynamic = "force-dynamic";

export const POST = route<{ id: string }>(async ({ req, db, user, params }) => {
  const { on } = await body(req, z.object({ on: z.boolean() }));
  return guard(() => setOpportunitySaved(db, user.id, assertUuid(params.id), on));
});
