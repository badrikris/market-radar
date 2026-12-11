import { z } from "zod";
import { body, route } from "@/lib/api";
import { archiveSignal } from "@/lib/feed/service";
import { svc } from "../../feed/_shared";

export const dynamic = "force-dynamic";

/** POST /api/signals/bulk-archive {ids} — explicit, user-selected bulk archive from Catch me up. */
export const POST = route(async ({ req, db, user }) => {
  const { ids } = await body(req, z.object({ ids: z.array(z.string().uuid()).min(1).max(200) }));
  const tokens: string[] = [];
  for (const id of [...new Set(ids)]) tokens.push((await svc(archiveSignal(db, user.id, id))).undoToken);
  return { archived: tokens.length, undoTokens: tokens };
});
