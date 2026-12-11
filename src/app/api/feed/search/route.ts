import { route } from "@/lib/api";
import { searchSignals } from "@/lib/feed/service";
import { getSetting } from "@/lib/repo/settings";
import { resolveAi } from "@/lib/ai/gateway";
import { parseFilters, safeCards } from "../_shared";

export const dynamic = "force-dynamic";

/** GET /api/feed/search?q=&filters… — full-text search, plus semantic matching when a semantic embedder is configured. */
export const GET = route(async ({ req, db, user }) => {
  const sp = req.nextUrl.searchParams;
  const { q = "", ...filters } = parseFilters(sp);
  if (!q.trim()) return { items: [], insights: [], semantic: false };
  const { embedder } = resolveAi(await getSetting(db, "ai"));
  const embed = embedder.semantic
    ? async (t: string) => (await embedder.embed([t]))[0]
    : null;
  try {
    const r = await searchSignals(db, user.id, q, filters, embed);
    return { ...r, items: safeCards(r.items), semantic: !!embed };
  } catch (e) {
    // An embedding provider outage must not break search: fall back to lexical only.
    if (!embed) throw e;
    console.warn("[search] semantic search failed, using full-text only", (e as Error).message);
    const r = await searchSignals(db, user.id, q, filters, null);
    return { ...r, items: safeCards(r.items), semantic: false };
  }
});
