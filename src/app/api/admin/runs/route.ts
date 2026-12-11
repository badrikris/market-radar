import { route } from "@/lib/api";
import { listRuns } from "@/lib/admin/service";

export const dynamic = "force-dynamic";

export const GET = route(async ({ db, req }) => ({ runs: await listRuns(db, Number(req.nextUrl.searchParams.get("limit") ?? 50) || 50) }), { admin: true });
