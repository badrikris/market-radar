import { route } from "@/lib/api";
import { clearReadingHistory } from "@/lib/feed/service";

export const dynamic = "force-dynamic";

/** Clears the signed-in user's own reading history. Reading history is private and only ever touched for the requesting user. */
export const POST = route(async ({ db, user }) => {
  await clearReadingHistory(db, user.id);
  return { ok: true };
});
