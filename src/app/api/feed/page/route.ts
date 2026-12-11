import { z } from "zod";
import { HttpError, route } from "@/lib/api";
import { feedPage } from "@/lib/feed/service";
import { safeCards } from "../_shared";

export const dynamic = "force-dynamic";

const Q = z.object({ session: z.string().uuid(), offset: z.coerce.number().int().min(0).max(10_000) });

/** GET /api/feed/page?session=&offset= — next page of a session snapshot (stable order). */
export const GET = route(async ({ req, db, user }) => {
  const sp = req.nextUrl.searchParams;
  const q = Q.parse({ session: sp.get("session"), offset: sp.get("offset") ?? 0 });
  const page = await feedPage(db, user.id, q.session, q.offset);
  if (!page) throw new HttpError(404, "Feed session expired");
  return { ...page, items: safeCards(page.items) };
});
