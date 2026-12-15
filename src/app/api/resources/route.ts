import { route } from "@/lib/api";
import { getResourcesPage } from "@/lib/resources/queries";

export const dynamic = "force-dynamic";

/** Market sizing sources grouped by value chain segment. Read-only. */
export const GET = route(async ({ req, db }) => {
  const p = req.nextUrl.searchParams;
  const s = (k: string) => p.get(k)?.slice(0, 200) || null;
  return getResourcesPage(db, { type: s("type"), segment: s("segment"), q: s("q") });
});
