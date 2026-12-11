import { HttpError, route } from "@/lib/api";
import { latestBriefing, sendBriefingHighlights, telegramStatus } from "@/lib/notify/telegram";

export const dynamic = "force-dynamic";

/** Sends the latest briefing's highlights now, even if automatic delivery is off. Administrators only. */
export const POST = route(async ({ db }) => {
  const st = telegramStatus();
  if (!st.configured) throw new HttpError(400, `Telegram is not configured. Missing: ${st.missing.join(", ")}`);
  const briefing = await latestBriefing(db);
  if (!briefing) throw new HttpError(404, "No briefing yet. Run the pipeline first.");
  const r = await sendBriefingHighlights(db, briefing, {}, { force: true });
  if (r.status === "error") throw new HttpError(502, r.error);
  if (r.status === "skipped") throw new HttpError(400, r.reason);
  return r;
}, { admin: true });
