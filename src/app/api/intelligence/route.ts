import { route } from "@/lib/api";
import { getIntelligencePage } from "@/lib/intel/queries";

export const dynamic = "force-dynamic";

/** The full intelligence page model. ?briefing=<id> or ?date=YYYY-MM-DD&kind=morning|evening. */
export const GET = route(async ({ req, db, user }) => {
  const p = req.nextUrl.searchParams;
  return getIntelligencePage(db, user.id, { briefingId: p.get("briefing"), date: p.get("date"), kind: p.get("kind") });
});
