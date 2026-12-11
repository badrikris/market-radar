import { z } from "zod";
import { body, route } from "@/lib/api";
import { assignOwner } from "@/lib/intel/opportunities";
import { assertUuid, guard } from "../../_shared";

export const dynamic = "force-dynamic";

export const POST = route<{ id: string }>(async ({ req, db, user, params }) => {
  const { ownerId } = await body(req, z.object({ ownerId: z.string().uuid().nullable() }));
  await guard(() => assignOwner(db, user, assertUuid(params.id), ownerId));
  return { ok: true };
});
