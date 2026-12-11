import { body, HttpError, route } from "@/lib/api";
import { deleteRow, isUuid, updateWatchlist } from "@/lib/admin/service";
import { WatchlistPatch } from "@/lib/admin/validation";

export const dynamic = "force-dynamic";

export const PATCH = route<{ id: string }>(async ({ req, db, params }) => {
  if (!isUuid(params.id)) throw new HttpError(404, "Not found");
  return updateWatchlist(db, params.id, await body(req, WatchlistPatch));
}, { admin: true });

export const DELETE = route<{ id: string }>(async ({ db, params }) => {
  if (!isUuid(params.id)) throw new HttpError(404, "Not found");
  return deleteRow(db, "watchlists", params.id);
}, { admin: true });
