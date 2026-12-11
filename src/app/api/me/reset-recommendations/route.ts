import { route } from "@/lib/api";
import { resetRecommendations } from "@/lib/feed/service";

export const dynamic = "force-dynamic";

/** Clears learned (behavioural) preferences; keeps reading history, saved items and explicit follows. */
export const POST = route(async ({ db, user }) => {
  await db.query("insert into user_preferences(user_id) values ($1) on conflict do nothing", [user.id]);
  await resetRecommendations(db, user.id);
  return { ok: true };
});
