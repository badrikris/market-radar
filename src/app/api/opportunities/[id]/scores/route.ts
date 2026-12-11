import { z } from "zod";
import { body, route } from "@/lib/api";
import { SCORE_DIMENSIONS, setScore } from "@/lib/intel/opportunities";
import { assertUuid, guard } from "../../_shared";

export const dynamic = "force-dynamic";

/** Sets one score dimension (1–5) or clears it to Unknown (null); recomputes score and evidence coverage. */
export const POST = route<{ id: string }>(async ({ req, db, user, params }) => {
  const { dimension, value } = await body(req, z.object({ dimension: z.enum(SCORE_DIMENSIONS), value: z.number().int().min(1).max(5).nullable() }));
  return guard(() => setScore(db, user, assertUuid(params.id), dimension, value));
});
