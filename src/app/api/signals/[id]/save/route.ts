import { z } from "zod";
import { body, route } from "@/lib/api";
import { setSaved } from "@/lib/feed/service";
import { signalId, svc } from "../../../feed/_shared";

export const dynamic = "force-dynamic";

/** POST /api/signals/[id]/save {saved} */
export const POST = route<{ id: string }>(async ({ req, db, user, params }) => {
  const { saved } = await body(req, z.object({ saved: z.boolean() }));
  return svc(setSaved(db, user.id, signalId(params), saved));
});
