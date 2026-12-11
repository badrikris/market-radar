import { body, HttpError, route } from "@/lib/api";
import { deleteRow, isUuid, updateSource } from "@/lib/admin/service";
import { SourcePatch } from "@/lib/admin/validation";

export const dynamic = "force-dynamic";

export const PATCH = route<{ id: string }>(async ({ req, db, params }) => {
  if (!isUuid(params.id)) throw new HttpError(404, "Not found");
  return updateSource(db, params.id, await body(req, SourcePatch));
}, { admin: true });

export const DELETE = route<{ id: string }>(async ({ db, params }) => {
  if (!isUuid(params.id)) throw new HttpError(404, "Not found");
  return deleteRow(db, "sources", params.id);
}, { admin: true });
