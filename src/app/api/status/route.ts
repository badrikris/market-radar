import { route } from "@/lib/api";
import { getAppStatus } from "@/lib/status/status";

export const dynamic = "force-dynamic";
export const GET = route(async ({ db, user }) => getAppStatus(db, user.id));
