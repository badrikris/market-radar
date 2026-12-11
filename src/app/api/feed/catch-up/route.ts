import { z } from "zod";
import { route } from "@/lib/api";
import { catchUp } from "@/lib/feed/service";
import { safeCards } from "../_shared";

export const dynamic = "force-dynamic";

const Range = z.enum(["since_last_visit", "24h", "7d", "significant", "followed"]);

/** GET /api/feed/catch-up?range= — unread items grouped by theme. */
export const GET = route(async ({ req, db, user }) => {
  const range = Range.parse(req.nextUrl.searchParams.get("range") ?? "since_last_visit");
  const r = await catchUp(db, user.id, range, user.previousVisitAt);
  return { range, previousVisitAt: user.previousVisitAt, ...r, groups: r.groups.map((g) => ({ ...g, items: safeCards(g.items) })) };
});
