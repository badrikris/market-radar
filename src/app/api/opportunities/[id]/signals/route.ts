import { z } from "zod";
import { body, route } from "@/lib/api";
import { linkSignal } from "@/lib/intel/opportunities";
import { assertUuid, guard } from "../../_shared";

export const dynamic = "force-dynamic";

/** Links an additional signal to the opportunity as evidence. */
export const POST = route<{ id: string }>(async ({ req, db, user, params }) => {
  const { signalId, note } = await body(req, z.object({ signalId: z.string().uuid(), note: z.string().max(2000).nullish() }));
  await guard(() => linkSignal(db, user, assertUuid(params.id), signalId, note ?? null));
  return { ok: true };
});
