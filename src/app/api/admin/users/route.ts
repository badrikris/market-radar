import { route } from "@/lib/api";
import { listUsers } from "@/lib/admin/service";

export const dynamic = "force-dynamic";

/** Identity and role only; no reading history or annotations. */
export const GET = route(async ({ db, user }) => ({ users: await listUsers(db), currentUserId: user.id }), { admin: true });
