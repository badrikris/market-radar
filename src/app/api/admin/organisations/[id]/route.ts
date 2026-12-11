import { body, HttpError, route } from "@/lib/api";
import { deleteRow, isUuid, updateOrganisation } from "@/lib/admin/service";
import { OrganisationPatch } from "@/lib/admin/validation";

export const dynamic = "force-dynamic";

export const PATCH = route<{ id: string }>(async ({ req, db, params }) => {
  if (!isUuid(params.id)) throw new HttpError(404, "Not found");
  return updateOrganisation(db, params.id, await body(req, OrganisationPatch));
}, { admin: true });

export const DELETE = route<{ id: string }>(async ({ db, params }) => {
  if (!isUuid(params.id)) throw new HttpError(404, "Not found");
  return deleteRow(db, "organisations", params.id);
}, { admin: true });
