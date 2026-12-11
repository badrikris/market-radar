import { body, route } from "@/lib/api";
import { blockSource } from "@/lib/feed/service";
import { BlockSourceInput } from "@/lib/admin/validation";

export const dynamic = "force-dynamic";

export const POST = route(async ({ req, db, user }) => {
  const b = await body(req, BlockSourceInput);
  await blockSource(db, user.id, b.source, b.on);
  return { ok: true, ...b };
});
