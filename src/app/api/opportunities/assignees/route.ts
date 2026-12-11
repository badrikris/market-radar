import { route } from "@/lib/api";
import { listAssignableUsers } from "@/lib/intel/opportunities";

export const dynamic = "force-dynamic";

/** Users who can own an opportunity. Returns id and name only. */
export const GET = route(async ({ db }) => ({ users: await listAssignableUsers(db) }));
