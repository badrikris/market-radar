import { z } from "zod";
import { body, route } from "@/lib/api";
import { trackInteraction } from "@/lib/feed/service";
import { signalId, svc } from "../../../feed/_shared";

export const dynamic = "force-dynamic";

const Type = z.enum(["expand_intelligence", "think_further", "explore_opportunity", "return_to_saved", "impression"]);

/** POST /api/signals/[id]/interaction {type} — implicit preference signals. */
export const POST = route<{ id: string }>(async ({ req, db, user, params }) => {
  const { type } = await body(req, z.object({ type: Type }));
  await svc(trackInteraction(db, user.id, signalId(params), type));
  return { ok: true };
});
