import { route } from "@/lib/api";
import { sourcesHealth } from "@/lib/admin/service";

export const dynamic = "force-dynamic";

export const GET = route(async ({ db }) => sourcesHealth(db), { admin: true });
