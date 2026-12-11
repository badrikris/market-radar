import { z } from "zod";
import { route } from "@/lib/api";
import { newSignalCount } from "@/lib/feed/service";

export const dynamic = "force-dynamic";

/** GET /api/feed/new-count?since=<snapshotAt> */
export const GET = route(async ({ req, db, user }) => {
  const since = z.string().max(40).refine((s) => !isNaN(new Date(s).getTime())).parse(req.nextUrl.searchParams.get("since"));
  return { count: await newSignalCount(db, user.id, new Date(since).toISOString()) };
});
