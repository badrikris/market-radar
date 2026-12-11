import { z } from "zod";
import { body, route } from "@/lib/api";
import { undo } from "@/lib/feed/service";
import { svc } from "../../feed/_shared";

export const dynamic = "force-dynamic";

/** POST /api/signals/undo {token} — reverts the reading/archive state change recorded by the token. */
export const POST = route(async ({ req, db, user }) => {
  const { token } = await body(req, z.object({ token: z.string().uuid() }));
  return svc(undo(db, user.id, token));
});
