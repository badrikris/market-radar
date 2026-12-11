import { route } from "@/lib/api";
import { getMe } from "@/lib/admin/service";

export const dynamic = "force-dynamic";

export const GET = route(async ({ db, user }) => getMe(db, user));
