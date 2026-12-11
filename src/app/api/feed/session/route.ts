import { z } from "zod";
import { route } from "@/lib/api";
import { createFeedSession, feedPage } from "@/lib/feed/service";
import { safeCards } from "../_shared";

export const dynamic = "force-dynamic";

const Tab = z.enum(["for_you", "latest", "following"]);

/** GET /api/feed/session?tab= — snapshots a stable ranking and returns its first page. */
export const GET = route(async ({ req, db, user }) => {
  const tab = Tab.parse(req.nextUrl.searchParams.get("tab") ?? "for_you");
  const s = await createFeedSession(db, user.id, tab);
  const page = await feedPage(db, user.id, s.sessionId, 0);
  return { sessionId: s.sessionId, snapshotAt: s.snapshotAt, total: s.total, items: safeCards(page?.items ?? []), nextOffset: page?.nextOffset ?? null };
});
