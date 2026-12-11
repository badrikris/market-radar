import { body, route } from "@/lib/api";
import { createSource, listSources } from "@/lib/admin/service";
import { SourceInput } from "@/lib/admin/validation";

export const dynamic = "force-dynamic";

export const GET = route(async ({ db }) => ({ sources: await listSources(db) }), { admin: true });
export const POST = route(async ({ req, db }) => createSource(db, await body(req, SourceInput)), { admin: true });
