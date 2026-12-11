import { route } from "@/lib/api";
import { adminSettingsView } from "@/lib/admin/service";

export const dynamic = "force-dynamic";

/** All administrator settings. Environment variables are reported by name and presence only. */
export const GET = route(async ({ db }) => adminSettingsView(db), { admin: true });
