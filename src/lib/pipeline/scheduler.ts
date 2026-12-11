import type { Db } from "@/lib/db/types";
import type { Schedule } from "@/lib/config/defaults";
import { getSetting } from "@/lib/repo/settings";
import { runPipeline, type RunDeps, type RunOutcome } from "./runner";

/** Offset (ms) of a time zone at a given instant: local wall time minus UTC. */
export function tzOffsetMs(at: Date, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** Converts a local date (YYYY-MM-DD) and time (HH:MM) in a time zone to a UTC instant. */
export function zonedTimeToUtc(date: string, time: string, timeZone: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let ts = guess - tzOffsetMs(new Date(guess), timeZone);
  ts = guess - tzOffsetMs(new Date(ts), timeZone); // second pass handles DST boundaries
  return new Date(ts);
}

export function localDate(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export interface Slot {
  slotKey: string;
  kind: "morning" | "evening";
  scheduledFor: Date;
}

/** All slots for yesterday and today (local), sorted by time. */
function slotsAround(now: Date, s: Schedule): Slot[] {
  const today = localDate(now, s.timezone);
  const out: Slot[] = [];
  for (const day of [addDays(today, -1), today, addDays(today, 1)]) {
    for (const r of s.runs) out.push({ slotKey: `${day}:${r.kind}`, kind: r.kind, scheduledFor: zonedTimeToUtc(day, r.time, s.timezone) });
  }
  return out.sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime());
}

/** The most recent slot that is due (scheduled time passed, within the grace window). */
export function dueSlot(now: Date, s: Schedule): Slot | null {
  const past = slotsAround(now, s).filter((x) => x.scheduledFor <= now && now.getTime() - x.scheduledFor.getTime() <= s.graceHours * 3600_000);
  return past.at(-1) ?? null;
}

export function nextSlot(now: Date, s: Schedule): Slot | null {
  if (!s.enabled) return null;
  return slotsAround(now, s).find((x) => x.scheduledFor > now) ?? null;
}

/**
 * One scheduler tick. Safe to call from many places at once (worker loop, cron endpoint, in-process
 * timer): slot claiming and the pipeline lock make it idempotent.
 */
export async function schedulerTick(db: Db, deps: RunDeps = {}): Promise<RunOutcome | { status: "idle"; reason: string }> {
  const schedule = await getSetting(db, "schedule");
  // Automatic runs are off by default: runs are started with Run now. Nothing runs here, not even the initial scan.
  if (!schedule.enabled) return { status: "idle", reason: "schedule disabled" };
  const now = deps.now?.() ?? new Date();
  const anySuccess = (await db.query("select 1 from agent_runs where status in ('succeeded','partial') limit 1")).rows.length > 0;
  if (!anySuccess) {
    // First configuration: historical scan of the previous N days.
    return runPipeline(db, { kind: "initial", trigger: "schedule", slotKey: "initial" }, deps);
  }
  const slot = dueSlot(now, schedule);
  if (!slot) return { status: "idle", reason: "no slot due" };
  return runPipeline(db, { kind: slot.kind, trigger: "schedule", slotKey: slot.slotKey, scheduledFor: slot.scheduledFor }, deps);
}

/** Long-running loop used by the worker process and the optional embedded scheduler. */
export function startSchedulerLoop(getDb: () => Promise<Db>, intervalMs = 60_000, log: (m: string) => void = console.log) {
  let stopped = false;
  let running = false;
  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try {
      const r = await schedulerTick(await getDb());
      if (r.status !== "idle") log(`[scheduler] ${JSON.stringify(r)}`);
    } catch (e) {
      log(`[scheduler] tick failed: ${(e as Error).message}`);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, intervalMs);
  void tick();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
