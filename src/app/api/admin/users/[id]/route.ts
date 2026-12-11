import { body, HttpError, route } from "@/lib/api";
import { isUuid, setUserRole } from "@/lib/admin/service";
import { RoleInput } from "@/lib/admin/validation";

export const dynamic = "force-dynamic";

export const PATCH = route<{ id: string }>(async ({ req, db, params }) => {
  if (!isUuid(params.id)) throw new HttpError(404, "Not found");
  const { role } = await body(req, RoleInput);
  return setUserRole(db, params.id, role);
}, { admin: true });
