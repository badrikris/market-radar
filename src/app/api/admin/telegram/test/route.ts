import { HttpError, route } from "@/lib/api";
import { sendTelegramMessage, TelegramError, telegramStatus } from "@/lib/notify/telegram";

export const dynamic = "force-dynamic";

/** Sends a short test message to the configured Telegram chat. Administrators only. */
export const POST = route(async () => {
  const st = telegramStatus();
  if (!st.configured) throw new HttpError(400, `Telegram is not configured. Missing: ${st.missing.join(", ")}`);
  try {
    await sendTelegramMessage("<b>Market Radar</b>\nTest message. Telegram delivery is working; briefing highlights will arrive here after each run.");
  } catch (e) {
    throw new HttpError(e instanceof TelegramError && e.kind === "not_configured" ? 400 : 502, (e as Error).message);
  }
  return { sent: true };
}, { admin: true });
