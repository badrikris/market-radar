import { body, route } from "@/lib/api";
import { getMe, updatePreferences } from "@/lib/admin/service";
import { PreferencesInput } from "@/lib/admin/validation";

export const dynamic = "force-dynamic";

export const PATCH = route(async ({ req, db, user }) => {
  await updatePreferences(db, user.id, await body(req, PreferencesInput));
  return getMe(db, user);
});
