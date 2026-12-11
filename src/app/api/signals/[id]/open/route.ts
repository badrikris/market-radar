import { z } from "zod";
import { body, route } from "@/lib/api";
import { recordOpen } from "@/lib/feed/service";
import { signalId, svc } from "../../../feed/_shared";

export const dynamic = "force-dynamic";

/** POST /api/signals/[id]/open {url} — records an open (not a confirmed read) and archives per the user's preference. */
export const POST = route<{ id: string }>(async ({ req, db, user, params }) => {
  const { url } = await body(req, z.object({ url: z.string().max(2048) }));
  return svc(recordOpen(db, user.id, signalId(params), url));
});
