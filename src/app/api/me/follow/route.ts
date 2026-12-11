import { body, route } from "@/lib/api";
import { follow } from "@/lib/feed/service";
import { FollowInput } from "@/lib/admin/validation";

export const dynamic = "force-dynamic";

export const POST = route(async ({ req, db, user }) => {
  const f = await body(req, FollowInput);
  await follow(db, user.id, f.kind, f.value, f.on);
  return { ok: true, ...f };
});
