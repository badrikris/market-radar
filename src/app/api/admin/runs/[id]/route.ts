import { HttpError, route } from "@/lib/api";
import { isUuid, runDetail } from "@/lib/admin/service";

export const dynamic = "force-dynamic";

export const GET = route<{ id: string }>(async ({ db, params }) => {
  if (!isUuid(params.id)) throw new HttpError(404, "Run not found");
  return runDetail(db, params.id);
}, { admin: true });
