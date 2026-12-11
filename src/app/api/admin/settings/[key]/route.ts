import { body, HttpError, route } from "@/lib/api";
import { z } from "zod";
import { updateAdminSetting } from "@/lib/admin/service";
import { isSettingKey } from "@/lib/admin/validation";

export const dynamic = "force-dynamic";

/** Replaces one setting. Validated by zod (setSetting) and recorded with updated_by. */
export const PUT = route<{ key: string }>(async ({ req, db, user, params }) => {
  if (!isSettingKey(params.key)) throw new HttpError(404, "Unknown setting");
  const { value } = await body(req, z.object({ value: z.unknown() }));
  return { key: params.key, value: await updateAdminSetting(db, params.key, value, user.id) };
}, { admin: true });
