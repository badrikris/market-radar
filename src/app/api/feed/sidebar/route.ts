import { route } from "@/lib/api";
import { getSidebar } from "@/lib/feed/sidebar";
import { getSetting } from "@/lib/repo/settings";
import { safeExternalHref } from "@/lib/security/url-safety";

export const dynamic = "force-dynamic";

/** GET /api/feed/sidebar — discovery data, follows, today's reading summary and unread count for the current user. */
export const GET = route(async ({ db, user }) => {
  const schedule = await getSetting(db, "schedule");
  const s = await getSidebar(db, user.id, schedule.timezone);
  const href = s.discovery ? safeExternalHref(s.discovery.sourceUrl) : null;
  return { ...s, discovery: s.discovery && href ? { ...s.discovery, sourceUrl: href } : null };
});
