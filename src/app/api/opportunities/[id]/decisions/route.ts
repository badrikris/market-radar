import { z } from "zod";
import { body, route } from "@/lib/api";
import { recordDecision } from "@/lib/intel/opportunities";
import { assertUuid, guard } from "../../_shared";

export const dynamic = "force-dynamic";

export const POST = route<{ id: string }>(async ({ req, db, user, params }) => {
  const { decision, rationale } = await body(req, z.object({ decision: z.string().trim().min(1).max(500), rationale: z.string().trim().min(1).max(4000) }));
  await guard(() => recordDecision(db, user, assertUuid(params.id), decision, rationale));
  return { ok: true };
});
