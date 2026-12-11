import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { addFeed, deps, fakeFetch, longText, makeUser, rss, testDb } from "./helpers";
import type { Db } from "@/lib/db/types";
import {
  archiveSignal, blockSource, createFeedSession, feedPage, getCard, listTab, markRead, recordOpen, restoreSignal, setFeedback, setSaved, undo,
} from "@/lib/feed/service";
import { runPipeline } from "@/lib/pipeline/runner";
import { getSidebar } from "@/lib/feed/sidebar";
import { createSession } from "@/lib/auth/users";

const ctx = vi.hoisted(() => ({ db: null as unknown, token: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (ctx.token ? { value: ctx.token } : undefined) }) }));
vi.mock("@/lib/db/client", () => ({ getDb: async () => ctx.db }));

interface Seed {
  headline?: string;
  organisations?: string[];
  themes?: string[];
  category?: string;
  contentType?: string;
  source?: string;
  relevance?: number;
  impact?: number;
  novelty?: number;
  industry?: string;
  discoveredAt?: Date;
  eventId?: string;
}

let n = 0;
async function seed(db: Db, s: Seed = {}) {
  n++;
  const eventId = s.eventId ?? (await db.query<{ id: string }>("insert into market_events(title, fingerprint, organisations) values ($1,$2,$3) returning id", [s.headline ?? `Event ${n}`, `fp-${n}-${Math.random()}`, s.organisations ?? []])).rows[0].id;
  const r = await db.query<{ id: string }>(
    `insert into market_signals(event_id, original_headline, factual_summary, organisation, organisations, industry, category, content_type, themes, source_url, source_name,
       relevance_score, impact_score, novelty_score, discovered_at, publication_date, overall_score)
     values ($1,$2,'Summary of the development.',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14,50) returning id`,
    [eventId, s.headline ?? `Signal ${n}`, s.organisations?.[0] ?? null, s.organisations ?? [], s.industry ?? "scholarly_publishing", s.category ?? "product", s.contentType ?? "news",
      s.themes ?? [], `https://news.example.org/${n}`, s.source ?? "Example News", s.relevance ?? 3, s.impact ?? 3, s.novelty ?? 3, (s.discoveredAt ?? new Date()).toISOString()],
  );
  return { id: r.rows[0].id, eventId };
}

async function ids(db: Db, userId: string, tab: "for_you" | "latest" = "latest") {
  const s = await createFeedSession(db, userId, tab);
  const p = await feedPage(db, userId, s.sessionId, 0, 100);
  return p!.items.map((i) => i.id);
}

async function setMode(db: Db, userId: string, mode: string) {
  await db.query("insert into user_preferences(user_id, archive_mode) values ($1,$2) on conflict (user_id) do update set archive_mode = excluded.archive_mode", [userId, mode]);
}

const state = async (db: Db, userId: string, signalId: string) =>
  (await db.query<{ reading_status: string; archived_at: string | null; confirmed_read_at: string | null; saved: boolean; opened_at: string | null }>(
    "select reading_status, archived_at, confirmed_read_at, saved, opened_at from user_signal_states where user_id = $1 and signal_id = $2", [userId, signalId])).rows[0];

describe("feed functionality", () => {
  it("unread signals appear in the feed", async () => {
    const db = await testDb();
    const u = await makeUser(db, "a@tnqtech.com");
    const a = await seed(db);
    const b = await seed(db);
    expect(new Set(await ids(db, u.id))).toEqual(new Set([a.id, b.id]));
    expect(new Set(await ids(db, u.id, "for_you"))).toEqual(new Set([a.id, b.id]));
  });

  it("opening archives per preference and never records a confirmed read", async () => {
    const db = await testDb();
    const u = await makeUser(db, "a@tnqtech.com");
    const a = await seed(db);
    const card = await getCard(db, u.id, a.id);
    const r = await recordOpen(db, u.id, a.id, card!.sourceUrl);
    expect(r).toMatchObject({ archived: true, archiveMode: "on_open" });
    const st = await state(db, u.id, a.id);
    expect(st.reading_status).toBe("opened");
    expect(st.confirmed_read_at).toBeNull();
    expect(st.archived_at).not.toBeNull();
    expect(await ids(db, u.id)).not.toContain(a.id);

    const v = await makeUser(db, "v@tnqtech.com");
    await setMode(db, v.id, "on_mark_read");
    const r2 = await recordOpen(db, v.id, a.id, card!.sourceUrl);
    expect(r2).toMatchObject({ archived: false, archiveMode: "on_mark_read" });
    expect((await state(db, v.id, a.id)).archived_at).toBeNull();
    expect((await state(db, v.id, a.id)).reading_status).toBe("opened");
  });

  it("an opened URL that is not the source or a related source is replaced by the source URL", async () => {
    const db = await testDb();
    const u = await makeUser(db, "a@tnqtech.com");
    const a = await seed(db);
    const r = await recordOpen(db, u.id, a.id, "https://evil.example.com/");
    expect(r.url).toMatch(/^https:\/\/news\.example\.org\//);
  });

  it("mark as read archives and confirms the read", async () => {
    const db = await testDb();
    const u = await makeUser(db, "a@tnqtech.com");
    await setMode(db, u.id, "on_mark_read");
    const a = await seed(db);
    await markRead(db, u.id, a.id);
    const st = await state(db, u.id, a.id);
    expect(st.reading_status).toBe("read");
    expect(st.confirmed_read_at).not.toBeNull();
    expect(st.archived_at).not.toBeNull();
    expect(await ids(db, u.id)).not.toContain(a.id);
  });

  it("undo restores the previous state; saved stays saved through archive and undo", async () => {
    const db = await testDb();
    const u = await makeUser(db, "a@tnqtech.com");
    const a = await seed(db);
    await setSaved(db, u.id, a.id, true);
    const { undoToken } = await markRead(db, u.id, a.id);
    expect((await state(db, u.id, a.id)).saved).toBe(true);
    const saved = await listTab(db, u.id, "saved", {}, null);
    expect(saved.items.map((i) => i.id)).toEqual([a.id]);
    await undo(db, u.id, undoToken);
    const st = await state(db, u.id, a.id);
    expect(st).toMatchObject({ reading_status: "unread", archived_at: null, confirmed_read_at: null, saved: true });
    expect(await ids(db, u.id)).toContain(a.id);

    const open = await recordOpen(db, u.id, a.id, (await getCard(db, u.id, a.id))!.sourceUrl);
    await undo(db, u.id, open.undoToken);
    expect(await state(db, u.id, a.id)).toMatchObject({ reading_status: "unread", archived_at: null, opened_at: null, saved: true });
  });

  it("undo tokens belong to one user", async () => {
    const db = await testDb();
    const u = await makeUser(db, "a@tnqtech.com");
    const v = await makeUser(db, "b@tnqtech.com");
    const a = await seed(db);
    const { undoToken } = await markRead(db, u.id, a.id);
    await expect(undo(db, v.id, undoToken)).rejects.toThrow();
  });

  it("suppresses duplicate coverage of the same event (pipeline-merged duplicates show once)", async () => {
    const db = await testDb();
    const u = await makeUser(db, "a@tnqtech.com");
    await addFeed(db, "Feed A", "https://a.example.org/feed");
    await addFeed(db, "Feed B", "https://b.example.org/feed");
    const body = longText("Springer Nature acquires research integrity startup Signals to screen manuscripts.");
    const fetch = fakeFetch({
      "https://a.example.org/feed": { contentType: "application/rss+xml", body: rss([{ title: "Springer Nature acquires research integrity startup Signals", link: "https://a.example.org/sn", description: body }]) },
      "https://b.example.org/feed": { contentType: "application/rss+xml", body: rss([{ title: "Springer Nature to acquire Signals, the research integrity startup", link: "https://b.example.org/sn", description: longText("Springer Nature agreed to acquire Signals, a research integrity company.") }]) },
    });
    await runPipeline(db, { kind: "manual", trigger: "cli", slotKey: "m1" }, deps(fetch));
    const feed = await ids(db, u.id);
    expect(feed).toHaveLength(1);
    const card = await getCard(db, u.id, feed[0]);
    expect(card!.relatedSources.length).toBeGreaterThanOrEqual(1);
    // Opening any related coverage consumes the event.
    await recordOpen(db, u.id, feed[0], card!.relatedSources[0].url);
    expect(await ids(db, u.id)).toHaveLength(0);
  });

  it("a materially updated event reappears marked updated; a minor revision does not", async () => {
    const db = await testDb();
    const u = await makeUser(db, "a@tnqtech.com");
    const a = await seed(db);
    await markRead(db, u.id, a.id);
    expect(await ids(db, u.id)).not.toContain(a.id);

    await db.query("update market_signals set revision = revision + 1, updated_at = now() where id = $1", [a.id]);
    await db.query("update market_events set revision = revision + 1 where id = $1", [a.eventId]);
    expect(await ids(db, u.id)).not.toContain(a.id);

    await db.query("update market_signals set version = version + 1, revision = revision + 1, last_material_change = 'Pricing announced', updated_at = now() where id = $1", [a.id]);
    await db.query("update market_events set version = version + 1, revision = revision + 1 where id = $1", [a.eventId]);
    const s = await createFeedSession(db, u.id, "latest");
    const p = await feedPage(db, u.id, s.sessionId, 0, 50);
    const item = p!.items.find((i) => i.id === a.id);
    expect(item).toBeDefined();
    expect(item!.updated).toBe(true);
    expect(item!.lastMaterialChange).toBe("Pricing announced");
    expect(item!.reason).toMatch(/New development/);
  });

  it("archived signals can be restored to the feed", async () => {
    const db = await testDb();
    const u = await makeUser(db, "a@tnqtech.com");
    const a = await seed(db);
    await archiveSignal(db, u.id, a.id);
    expect(await ids(db, u.id)).not.toContain(a.id);
    const arch = await listTab(db, u.id, "archive", {}, null);
    expect(arch.items.map((i) => i.id)).toContain(a.id);
    await restoreSignal(db, u.id, a.id);
    expect(await ids(db, u.id)).toContain(a.id);
    expect((await listTab(db, u.id, "archive", {}, null)).items.map((i) => i.id)).not.toContain(a.id);
  });

  it("two users' reading histories are independent", async () => {
    const db = await testDb();
    const u = await makeUser(db, "a@tnqtech.com");
    const v = await makeUser(db, "b@tnqtech.com");
    const a = await seed(db);
    await markRead(db, u.id, a.id);
    await setSaved(db, u.id, a.id, true);
    expect(await ids(db, u.id)).not.toContain(a.id);
    expect(await ids(db, v.id)).toContain(a.id);
    expect((await getCard(db, v.id, a.id))!.saved).toBe(false);
    expect((await listTab(db, v.id, "saved", {}, null)).items).toHaveLength(0);
  });

  it("blocked sources are excluded", async () => {
    const db = await testDb();
    const u = await makeUser(db, "a@tnqtech.com");
    const a = await seed(db, { source: "Noisy Blog" });
    const b = await seed(db);
    await blockSource(db, u.id, "Noisy Blog", true);
    for (const tab of ["latest", "for_you"] as const) {
      const got = await ids(db, u.id, tab);
      expect(got).not.toContain(a.id);
      expect(got).toContain(b.id);
    }
  });

  it("explicit feedback changes ranking order", async () => {
    const db = await testDb();
    const u = await makeUser(db, "a@tnqtech.com");
    const a = await seed(db, { organisations: ["Alpha Press"], themes: [], category: "partnership", source: "Source A", relevance: 2, impact: 2 });
    const b = await seed(db, { organisations: ["Beta Corp"], themes: [], category: "funding", source: "Source B", relevance: 2, impact: 2 });
    const a2 = await seed(db, { organisations: ["Alpha Press"], themes: [], category: "partnership", source: "Source A", relevance: 2, impact: 2 });
    const b2 = await seed(db, { organisations: ["Beta Corp"], themes: [], category: "funding", source: "Source B", relevance: 2, impact: 2 });
    const before = await ids(db, u.id, "for_you");
    await setFeedback(db, u.id, a.id, "more");
    await setFeedback(db, u.id, b.id, "less");
    const after = await ids(db, u.id, "for_you");
    expect(after.indexOf(a2.id)).toBeLessThan(after.indexOf(b2.id));
    // And the reverse feedback reverses the order.
    const v = await makeUser(db, "v@tnqtech.com");
    await setFeedback(db, v.id, b.id, "more");
    await setFeedback(db, v.id, a.id, "less");
    const rev = await ids(db, v.id, "for_you");
    expect(rev.indexOf(b2.id)).toBeLessThan(rev.indexOf(a2.id));
    expect(before).toHaveLength(4);
  });

  it("strategically important signals remain eligible despite negative feedback", async () => {
    const db = await testDb();
    const u = await makeUser(db, "a@tnqtech.com");
    const seedOne = await seed(db, { organisations: ["Gamma"], category: "regulation", source: "Gov", relevance: 2 });
    const strategic = await seed(db, { organisations: ["Gamma"], category: "regulation", source: "Gov", relevance: 5, impact: 5 });
    for (let i = 0; i < 3; i++) await setFeedback(db, u.id, seedOne.id, "less");
    expect(await ids(db, u.id, "for_you")).toContain(strategic.id);
  });

  it("ordering is stable within a session; new signals do not reorder later pages", async () => {
    const db = await testDb();
    const u = await makeUser(db, "a@tnqtech.com");
    for (let i = 0; i < 30; i++) await seed(db, { discoveredAt: new Date(Date.now() - i * 3600_000), organisations: [`Org ${i % 7}`] });
    const s = await createFeedSession(db, u.id, "for_you");
    const p1 = await feedPage(db, u.id, s.sessionId, 0, 10);
    const ranked = (await db.query<{ ranked: { id: string }[] }>("select ranked from feed_sessions where id = $1", [s.sessionId])).rows[0].ranked.map((r) => r.id);
    for (let i = 0; i < 5; i++) await seed(db, { headline: `Fresh ${i}`, relevance: 5, impact: 5 });
    const p2 = await feedPage(db, u.id, s.sessionId, p1!.nextOffset!, 10);
    expect(p1!.items.map((x) => x.id)).toEqual(ranked.slice(0, 10));
    expect(p2!.items.map((x) => x.id)).toEqual(ranked.slice(10, 20));
    // Archiving an item in the middle of a session does not shift other items between pages.
    await archiveSignal(db, u.id, ranked[22]);
    const p3 = await feedPage(db, u.id, s.sessionId, p2!.nextOffset!, 10);
    expect(p3!.items.map((x) => x.id)).toEqual(ranked.slice(20, 30).filter((id) => id !== ranked[22]));
  });

  it("sidebar summarises reading activity for this user only", async () => {
    const db = await testDb();
    const u = await makeUser(db, "a@tnqtech.com");
    const v = await makeUser(db, "b@tnqtech.com");
    const a = await seed(db, { organisations: ["Elsevier"] });
    const b = await seed(db, { organisations: ["Elsevier"] });
    await markRead(db, u.id, a.id);
    await setSaved(db, u.id, b.id, true);
    await recordOpen(db, v.id, b.id, (await getCard(db, v.id, b.id))!.sourceUrl);
    const sb = await getSidebar(db, u.id);
    expect(sb.today).toMatchObject({ read: 1, opened: 0, saved: 1 });
    expect(sb.companies[0]).toMatchObject({ name: "Elsevier", count: 2 });
    expect(sb.unread).toBe(1);
  });
});

describe("feed API routes", () => {
  const call = async (mod: Promise<Record<string, unknown>>, method: string, path: string, body?: unknown, params: Record<string, string> = {}) => {
    const handler = (await mod)[method] as (req: NextRequest, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
    const req = new NextRequest(`http://localhost${path}`, { method, headers: { origin: "http://localhost", host: "localhost", "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const res = await handler(req, { params: Promise.resolve(params) });
    return { status: res.status, json: res.headers.get("content-type")?.includes("json") ? await res.json() : null, res };
  };

  it("serves sessions, pages, actions, undo, details, lists, search, catch-up and the sidebar", async () => {
    const db = await testDb();
    ctx.db = db;
    const u = await makeUser(db, "api@tnqtech.com");
    ctx.token = (await createSession(db, u.id)).token;
    for (let i = 0; i < 25; i++) await seed(db, { headline: `Wiley integrity screening update ${i}`, organisations: ["Wiley"], themes: ["research_integrity"] });

    const s = await call(import("@/app/api/feed/session/route"), "GET", "/api/feed/session?tab=latest");
    expect(s.status).toBe(200);
    expect(s.json.items).toHaveLength(20);
    const p2 = await call(import("@/app/api/feed/page/route"), "GET", `/api/feed/page?session=${s.json.sessionId}&offset=${s.json.nextOffset}`);
    expect(p2.json.items).toHaveLength(5);
    expect((await call(import("@/app/api/feed/page/route"), "GET", "/api/feed/page?session=not-a-uuid&offset=0")).status).toBe(400);

    const id = s.json.items[0].id as string;
    const open = await call(import("@/app/api/signals/[id]/open/route"), "POST", `/api/signals/${id}/open`, { url: s.json.items[0].sourceUrl }, { id });
    expect(open.json).toMatchObject({ archived: true, archiveMode: "on_open" });
    const und = await call(import("@/app/api/signals/undo/route"), "POST", "/api/signals/undo", { token: open.json.undoToken });
    expect(und.json).toMatchObject({ restored: true });
    expect((await call(import("@/app/api/signals/[id]/read/route"), "POST", "/x", {}, { id: "00000000-0000-4000-8000-000000000000" })).status).toBe(404);

    await call(import("@/app/api/signals/[id]/save/route"), "POST", "/x", { saved: true }, { id });
    await call(import("@/app/api/signals/[id]/annotations/route"), "POST", "/x", { content: "My take", kind: "interpretation" }, { id });
    const detail = await call(import("@/app/api/signals/[id]/route"), "GET", `/api/signals/${id}`, undefined, { id });
    expect(detail.status).toBe(200);
    expect(detail.json.card.saved).toBe(true);
    expect(detail.json.annotations[0].content).toBe("My take");

    const bulk = await call(import("@/app/api/signals/bulk-archive/route"), "POST", "/x", { ids: [s.json.items[1].id, s.json.items[2].id] });
    expect(bulk.json.archived).toBe(2);
    const arch = await call(import("@/app/api/feed/list/route"), "GET", "/api/feed/list?tab=archive&q=wiley");
    expect(arch.json.items).toHaveLength(2);
    const saved = await call(import("@/app/api/feed/list/route"), "GET", "/api/feed/list?tab=saved");
    expect(saved.json.items.map((x: { id: string }) => x.id)).toEqual([id]);

    const search = await call(import("@/app/api/feed/search/route"), "GET", "/api/feed/search?q=integrity%20screening");
    expect(search.json.items.length).toBeGreaterThan(0);
    expect(search.json.semantic).toBe(false);

    const cu = await call(import("@/app/api/feed/catch-up/route"), "GET", "/api/feed/catch-up?range=24h");
    expect(cu.json.total).toBeGreaterThan(0);
    expect(cu.json.groups[0].label).toBeTruthy();

    const nc = await call(import("@/app/api/feed/new-count/route"), "GET", `/api/feed/new-count?since=${encodeURIComponent(s.json.snapshotAt)}`);
    expect(nc.json.count).toBe(0);

    const sb = await call(import("@/app/api/feed/sidebar/route"), "GET", "/api/feed/sidebar");
    expect(sb.json.companies[0]).toMatchObject({ name: "Wiley", count: 25 });
    expect(sb.json.trendingThemes[0]).toMatchObject({ slug: "research_integrity", count: 25 });

    const img = await call(import("@/app/api/img/route"), "GET", "/api/img?u=http%3A%2F%2F169.254.169.254%2Flatest");
    expect(img.status).toBe(404);

    ctx.token = "";
    expect((await call(import("@/app/api/feed/sidebar/route"), "GET", "/api/feed/sidebar")).status).toBe(401);
    expect((await call(import("@/app/api/img/route"), "GET", "/api/img?u=x")).status).toBe(401);
  });
});
