import { body, route } from "@/lib/api";
import { createWatchlist, listWatchlists } from "@/lib/admin/service";
import { WatchlistInput } from "@/lib/admin/validation";

export const dynamic = "force-dynamic";

export const GET = route(async ({ db }) => ({ watchlists: await listWatchlists(db) }), { admin: true });
export const POST = route(async ({ req, db, user }) => createWatchlist(db, await body(req, WatchlistInput), user.id), { admin: true });
