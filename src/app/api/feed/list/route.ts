import { z } from "zod";
import { route } from "@/lib/api";
import { listTab } from "@/lib/feed/service";
import { parseFilters, safeCards } from "../_shared";

export const dynamic = "force-dynamic";

const Cursor = z.string().max(100).regex(/^[0-9T:.\-Z+]+\|[0-9a-f-]{36}$/i);

/** GET /api/feed/list?tab=saved|archive&cursor=&filters… — keyset-paginated Saved and Archive tabs. */
export const GET = route(async ({ req, db, user }) => {
  const sp = req.nextUrl.searchParams;
  const tab = z.enum(["saved", "archive"]).parse(sp.get("tab"));
  const cursor = sp.get("cursor") ? Cursor.parse(sp.get("cursor")) : null;
  const r = await listTab(db, user.id, tab, parseFilters(sp), cursor);
  return { ...r, items: safeCards(r.items) };
});
