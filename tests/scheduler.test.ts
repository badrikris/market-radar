import { describe, expect, it } from "vitest";
import { testDb } from "./helpers";
import { dueSlot, localDate, nextSlot, schedulerTick, zonedTimeToUtc } from "@/lib/pipeline/scheduler";
import { acquireLock, releaseLock } from "@/lib/pipeline/runner";
import { DEFAULT_SETTINGS, type Schedule } from "@/lib/config/defaults";
import { setSetting } from "@/lib/repo/settings";

const S: Schedule = { ...DEFAULT_SETTINGS.schedule, enabled: true, runs: [...DEFAULT_SETTINGS.schedule.runs] };
const at = (iso: string) => new Date(iso);

describe("time zones", () => {
  it("converts Asia/Kolkata wall time to UTC", () => {
    expect(zonedTimeToUtc("2026-12-11", "07:00", "Asia/Kolkata").toISOString()).toBe("2026-12-11T01:30:00.000Z");
    expect(zonedTimeToUtc("2026-12-11", "18:00", "Asia/Kolkata").toISOString()).toBe("2026-12-11T12:30:00.000Z");
    expect(zonedTimeToUtc("2026-12-11", "00:15", "Asia/Kolkata").toISOString()).toBe("2026-12-10T18:45:00.000Z");
  });

  it("handles daylight-saving zones", () => {
    expect(zonedTimeToUtc("2026-07-01", "07:00", "Europe/London").toISOString()).toBe("2026-07-01T06:00:00.000Z");
    expect(zonedTimeToUtc("2026-12-01", "07:00", "Europe/London").toISOString()).toBe("2026-12-01T07:00:00.000Z");
  });

  it("computes the local date in the schedule's zone", () => {
    expect(localDate(at("2026-12-10T19:00:00Z"), "Asia/Kolkata")).toBe("2026-12-11");
    expect(localDate(at("2026-12-10T19:00:00Z"), "UTC")).toBe("2026-12-10");
  });
});

describe("slots", () => {
  it("due slot respects the grace window", () => {
    const s = { ...S, graceHours: 6 };
    expect(dueSlot(at("2026-12-11T01:29:00Z"), s)).toBeNull(); // 06:59 IST: evening was 13h ago, morning not yet
    expect(dueSlot(at("2026-12-11T01:30:00Z"), s)?.slotKey).toBe("2026-12-11:morning"); // exactly 07:00 IST
    expect(dueSlot(at("2026-12-11T02:00:00Z"), s)?.slotKey).toBe("2026-12-11:morning"); // 07:30 IST
    expect(dueSlot(at("2026-12-11T07:29:00Z"), s)?.slotKey).toBe("2026-12-11:morning"); // 12:59 IST, 5h59m late
    expect(dueSlot(at("2026-12-11T07:31:00Z"), s)).toBeNull(); // 13:01 IST, outside 6h grace
    expect(dueSlot(at("2026-12-11T12:45:00Z"), s)?.slotKey).toBe("2026-12-11:evening"); // 18:15 IST
    expect(dueSlot(at("2026-12-11T18:29:00Z"), s)?.slotKey).toBe("2026-12-11:evening"); // 23:59 IST, 5h59m late
    expect(dueSlot(at("2026-12-11T19:00:00Z"), s)).toBeNull(); // 00:30 IST next day, 6h30m late
    expect(dueSlot(at("2026-12-11T19:00:00Z"), { ...s, graceHours: 12 })?.slotKey).toBe("2026-12-11:evening");
  });

  it("returns the next slot, including weekends", () => {
    // 2026-12-12 is a Saturday, 2026-12-13 a Sunday.
    expect(new Date("2026-12-12T00:00:00Z").getUTCDay()).toBe(6);
    expect(nextSlot(at("2026-12-11T13:00:00Z"), S)).toMatchObject({ slotKey: "2026-12-12:morning", kind: "morning" });
    expect(nextSlot(at("2026-12-11T13:00:00Z"), S)?.scheduledFor.toISOString()).toBe("2026-12-12T01:30:00.000Z");
    expect(nextSlot(at("2026-12-12T02:00:00Z"), S)?.slotKey).toBe("2026-12-12:evening");
    expect(nextSlot(at("2026-12-12T13:00:00Z"), S)?.slotKey).toBe("2026-12-13:morning");
    expect(dueSlot(at("2026-12-13T12:31:00Z"), S)?.slotKey).toBe("2026-12-13:evening"); // Sunday evening runs too
  });

  it("returns no next slot when the schedule is disabled", () => {
    expect(nextSlot(at("2026-12-11T13:00:00Z"), { ...S, enabled: false })).toBeNull();
  });

  it("is button-only by default: the tick never runs anything, not even the initial scan", async () => {
    const db = await testDb();
    expect(DEFAULT_SETTINGS.schedule.enabled).toBe(false);
    const out = await schedulerTick(db, { now: () => at("2026-12-11T02:00:00Z") });
    expect(out).toEqual({ status: "idle", reason: "schedule disabled" });
    expect((await db.query("select 1 from agent_runs")).rows).toHaveLength(0);
  });

  it("a disabled schedule makes the tick idle once the initial scan has run", async () => {
    const db = await testDb();
    await db.query("insert into agent_runs(slot_key, kind, trigger, status, finished_at) values ('initial','initial','schedule','succeeded', now())");
    await setSetting(db, "schedule", { ...S, enabled: false });
    const out = await schedulerTick(db, { now: () => at("2026-12-11T02:00:00Z") });
    expect(out).toEqual({ status: "idle", reason: "schedule disabled" });
    await setSetting(db, "schedule", S);
    const out2 = await schedulerTick(db, { now: () => at("2026-12-11T09:00:00Z") }); // 14:30 IST, nothing due
    expect(out2).toEqual({ status: "idle", reason: "no slot due" });
    expect((await db.query("select 1 from agent_runs")).rows).toHaveLength(1);
  });
});

describe("pipeline lease lock", () => {
  it("is exclusive, re-entrant for the holder, released explicitly and expires", async () => {
    const db = await testDb();
    expect(await acquireLock(db, "worker-a", 10)).toBe(true);
    expect(await acquireLock(db, "worker-b", 10)).toBe(false);
    expect(await acquireLock(db, "worker-a", 10)).toBe(true); // heartbeat renewal
    await releaseLock(db, "worker-b"); // not the holder: no effect
    expect(await acquireLock(db, "worker-b", 10)).toBe(false);
    await releaseLock(db, "worker-a");
    expect(await acquireLock(db, "worker-b", 10)).toBe(true);

    // Expiry: a crashed holder's lease lapses and another process can take over.
    await db.query("update app_settings set value = jsonb_set(value, '{until}', to_jsonb((now() - interval '1 minute')::text)) where key = 'pipeline_lock'");
    expect(await acquireLock(db, "worker-c", 10)).toBe(true);
    expect(await acquireLock(db, "worker-b", 10)).toBe(false);
  });
});
