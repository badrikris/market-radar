import { body, route } from "@/lib/api";
import { z } from "zod";
import { nextSlot } from "@/lib/pipeline/scheduler";
import { validateAdminSetting } from "@/lib/admin/validation";
import type { Schedule } from "@/lib/config/defaults";

export const dynamic = "force-dynamic";

/** Next run for an unsaved schedule, so the form can show it in the selected time zone. */
export const POST = route(async ({ req }) => {
  const { schedule } = await body(req, z.object({ schedule: z.unknown() }));
  const v = validateAdminSetting("schedule", schedule);
  if (!v.ok) return { valid: false, issues: v.issues, nextRunAt: null };
  const s = v.value as Schedule;
  const next = nextSlot(new Date(), s);
  return { valid: true, nextRunAt: next?.scheduledFor.toISOString() ?? null, kind: next?.kind ?? null, timezone: s.timezone };
}, { admin: true });
