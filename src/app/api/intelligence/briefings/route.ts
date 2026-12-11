import { route } from "@/lib/api";
import { listBriefings } from "@/lib/intel/queries";

export const dynamic = "force-dynamic";

/** Previous briefings (newest first) for the date selector. */
export const GET = route(async ({ req, db }) => {
  const limit = Math.min(200, Math.max(1, Number(req.nextUrl.searchParams.get("limit")) || 60));
  return { briefings: await listBriefings(db, limit) };
});
