import { describe, expect, it } from "vitest";
import { makeUser, testDb } from "./helpers";
import { seedSignal } from "./intelligence.fixtures";
import type { Db } from "@/lib/db/types";
import {
  addEvidence, checkEvidenceLevel, checkStatusChange, createUserOpportunity, getOpportunityDetail, linkSignal, OpportunityError, recordDecision,
  setOpportunitySaved, setOpportunityStatus, setScore,
} from "@/lib/intel/opportunities";
import { emptyBrief } from "@/lib/intel/explore";
import { listOpportunities } from "@/lib/intel/queries";

async function setup() {
  const db = await testDb();
  const admin = await makeUser(db, "admin@example.com", "admin");
  const pm = await makeUser(db, "pm@example.com");
  const sig = await seedSignal(db, { headline: "Publisher pays for integrity screening", url: "https://news.example.org/s1" });
  const id = await createUserOpportunity(db, pm, { ...emptyBrief(sig), name: "Integrity screening", customer_problem: "Manual screening is slow" }, [sig]);
  return { db, admin, pm, sig, id };
}

const decisions = (db: Db, id: string) => db.query<{ from_status: string; to_status: string; decided_by: string }>("select from_status, to_status, decided_by from opportunity_decisions where opportunity_id = $1 and from_status is not null order by created_at", [id]).then((r) => r.rows);

describe("status rules (pure)", () => {
  it("non-admin cannot validate; admin needs validation evidence", () => {
    expect(checkStatusChange({ role: "user", from: "validating", to: "validated", validationEvidence: 5 })).toMatchObject({ ok: false, status: 403 });
    expect(checkStatusChange({ role: "admin", from: "validating", to: "validated", validationEvidence: 0 })).toMatchObject({ ok: false, status: 409 });
    expect(checkStatusChange({ role: "admin", from: "validating", to: "validated", validationEvidence: 1 })).toEqual({ ok: true });
    for (const to of ["new", "exploring", "validating", "deferred", "rejected"]) expect(checkStatusChange({ role: "user", from: "new", to, validationEvidence: 0 })).toEqual({ ok: true });
    expect(checkStatusChange({ role: "user", from: "validated", to: "rejected", validationEvidence: 1 })).toMatchObject({ ok: false, status: 403 });
    expect(checkStatusChange({ role: "user", from: "new", to: "bogus", validationEvidence: 0 })).toMatchObject({ ok: false, status: 400 });
    expect(checkEvidenceLevel({ role: "user", level: 4, status: "validated" })).toMatchObject({ ok: false });
    expect(checkEvidenceLevel({ role: "admin", level: 4, status: "exploring" })).toMatchObject({ ok: false });
    expect(checkEvidenceLevel({ role: "admin", level: 4, status: "validated" })).toEqual({ ok: true });
  });
});

describe("opportunity workflow", () => {
  it("creates a user opportunity with unknown scores kept null, no score below 50% coverage", async () => {
    const { db, pm, id, sig } = await setup();
    const o = (await getOpportunityDetail(db, pm.id, id))!;
    expect(o.origin).toBe("user");
    expect(o.evidence_level).toBe(1);
    expect(Object.values(o.scores).every((v) => v === null)).toBe(true);
    expect(o.score).toBeNull();
    expect(o.evidence_coverage).toBe(0);
    expect(o.signals.map((s) => s.id)).toEqual([sig]);
    const learned = (await db.query("select 1 from user_interaction_events where user_id = $1 and type = 'create_opportunity' and opportunity_id = $2", [pm.id, id])).rows;
    expect(learned).toHaveLength(1);
  });

  it("recomputes score and coverage when a dimension is set or cleared", async () => {
    const { db, pm, id } = await setup();
    let r = await setScore(db, pm, id, "commercialPotential", 4);
    expect(r.coverage).toBe(0.25);
    expect(r.score).toBeNull(); // below 50% coverage the score is withheld
    expect(r.scores.problemSignificance).toBeNull();
    await setScore(db, pm, id, "problemSignificance", 5);
    r = await setScore(db, pm, id, "evidenceOfDemand", 3);
    expect(r.coverage).toBe(0.65);
    expect(r.score).not.toBeNull();
    r = await setScore(db, pm, id, "evidenceOfDemand", null);
    expect(r.coverage).toBe(0.45);
    expect(r.score).toBeNull();
    expect(r.scores.evidenceOfDemand).toBeNull();
    await expect(setScore(db, pm, id, "whyNow", 7)).rejects.toBeInstanceOf(OpportunityError);
  });

  it("status change writes a decision record", async () => {
    const { db, pm, id } = await setup();
    await setOpportunityStatus(db, pm, id, "exploring", "Worth interviews");
    const d = await decisions(db, id);
    expect(d).toEqual([{ from_status: "new", to_status: "exploring", decided_by: pm.id }]);
    await recordDecision(db, pm, id, "Prioritise for Q1 discovery", "Strong fit with Integrity Central");
    const all = (await db.query("select decision from opportunity_decisions where opportunity_id = $1", [id])).rows;
    expect(all.length).toBe(3); // created + status + manual decision
  });

  it("only an admin can validate, and only with customer or commercial evidence; validation sets level 4", async () => {
    const { db, pm, admin, id } = await setup();
    await expect(setOpportunityStatus(db, pm, id, "validated")).rejects.toMatchObject({ status: 403 });
    await expect(setOpportunityStatus(db, admin, id, "validated")).rejects.toMatchObject({ status: 409 });
    await addEvidence(db, pm, id, { kind: "note", title: "Internal note" });
    await expect(setOpportunityStatus(db, admin, id, "validated")).rejects.toMatchObject({ status: 409 });
    await addEvidence(db, pm, id, { kind: "customer_feedback", title: "Editor interview", content: "Would pay per manuscript" });
    expect((await db.query<{ status: string }>("select status from opportunities where id = $1", [id])).rows[0].status).toBe("new");
    const r = await setOpportunityStatus(db, admin, id, "validated", "Three paying pilots agreed");
    expect(r).toEqual({ status: "validated", evidence_level: 4 });
    const o = (await getOpportunityDetail(db, admin.id, id))!;
    expect(o.evidence_level).toBe(4);
    expect(o.validated_by_name).toBe("admin");
    expect(o.validated_at).toBeTruthy();
    expect((await decisions(db, id)).at(-1)).toMatchObject({ to_status: "validated", decided_by: admin.id });
    // A non-admin cannot undo validation; an admin can, and level 4 is dropped.
    await expect(setOpportunityStatus(db, pm, id, "exploring")).rejects.toMatchObject({ status: 403 });
    const back = await setOpportunityStatus(db, admin, id, "exploring", "Pilot cancelled");
    expect(back.evidence_level).toBeLessThanOrEqual(3);
  });

  it("validates evidence URLs, links signals, saves per user", async () => {
    const { db, pm, admin, id } = await setup();
    await expect(addEvidence(db, pm, id, { kind: "link", title: "x", url: "javascript:alert(1)" })).rejects.toMatchObject({ status: 400 });
    await expect(addEvidence(db, pm, id, { kind: "link", title: "x", url: "http://169.254.169.254/latest" })).rejects.toMatchObject({ status: 400 });
    await addEvidence(db, pm, id, { kind: "link", title: "Report", url: "https://example.org/report" });
    const s2 = await seedSignal(db, { headline: "Second", url: "https://two.example.org/s2" });
    await linkSignal(db, pm, id, s2, "Corroborates demand");
    await setOpportunitySaved(db, pm.id, id, true);
    const o = (await getOpportunityDetail(db, pm.id, id))!;
    expect(o.signals).toHaveLength(2);
    expect(o.evidence[0].url).toBe("https://example.org/report");
    expect(o.saved).toBe(true);
    expect((await listOpportunities(db, admin.id))[0].saved).toBe(false);
  });

  it("refuses to create an opportunity without a real signal", async () => {
    const db = await testDb();
    const pm = await makeUser(db, "x@example.com");
    await expect(createUserOpportunity(db, pm, emptyBrief("11111111-1111-1111-1111-111111111111"), ["11111111-1111-1111-1111-111111111111"])).rejects.toMatchObject({ status: 400 });
  });
});
