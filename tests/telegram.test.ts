import { describe, expect, it } from "vitest";
import { addFeed, deps, fakeFetch, longText, rss, testDb } from "./helpers";
import type { Db } from "@/lib/db/types";
import { runPipeline } from "@/lib/pipeline/runner";
import { setSetting } from "@/lib/repo/settings";
import { DEFAULT_SETTINGS } from "@/lib/config/defaults";
import { validateAdminSetting } from "@/lib/admin/validation";
import {
  briefingForRun, formatHighlightMessages, notifyRunHighlights, selectHighlights, sendTelegramMessage, telegramStatus,
  type BriefingRef, type Highlight, type TelegramFetch,
} from "@/lib/notify/telegram";

const TOKEN = "123456:TEST-token-abc";
const ENV = { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: "42" };

/** Fake Telegram Bot API: records sent messages, no network. */
function fakeTelegram(reply: { ok?: boolean; status?: number; body?: unknown; throws?: string } = {}) {
  const sent: { url: string; body: { chat_id: string; text: string; parse_mode: string } }[] = [];
  const fn: TelegramFetch = async (url, init) => {
    if (reply.throws) throw new Error(reply.throws);
    sent.push({ url, body: JSON.parse(init.body) });
    return { ok: reply.ok ?? true, status: reply.status ?? 200, json: async () => reply.body ?? { ok: true } };
  };
  return Object.assign(fn, { sent });
}

const NOW = new Date("2026-12-11T02:00:00Z");
const day = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toUTCString();

async function addSignal(db: Db, i: number, opts: { url?: string; score?: number; why?: string | null; interp?: "ai" | "heuristic" | "none"; headline?: string } = {}) {
  const ev = await db.query<{ id: string }>("insert into market_events(title, fingerprint) values ($1, $2) returning id", [`Event ${i}`, `fp-${i}`]);
  const r = await db.query<{ id: string }>(
    `insert into market_signals(event_id, original_headline, factual_summary, category, source_url, source_name, overall_score, why_it_matters, interpretation_source)
     values ($1,$2,$3,'publishing',$4,$5,$6,$7,$8) returning id`,
    [ev.rows[0].id, opts.headline ?? `Headline ${i}`, `Publisher ${i} announced a change. More detail follows here.`, opts.url ?? `https://news.example.org/${i}`, `Source ${i}`, opts.score ?? i, opts.why === undefined ? `Why ${i}` : opts.why, opts.interp ?? "ai"],
  );
  return r.rows[0].id;
}

const briefing = (signalIds: string[], extra: Partial<BriefingRef> = {}): BriefingRef => ({ id: "b1", kind: "morning", briefingDate: "2026-12-11", status: "complete", sourcesReviewed: 37, signalIds, ...extra });

describe("Telegram configuration", () => {
  it("reports missing environment variables by name", () => {
    expect(telegramStatus({})).toEqual({ configured: false, missing: ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"] });
    expect(telegramStatus({ TELEGRAM_BOT_TOKEN: "x", TELEGRAM_CHAT_ID: " " })).toEqual({ configured: false, missing: ["TELEGRAM_CHAT_ID"] });
    expect(telegramStatus(ENV).configured).toBe(true);
  });

  it("validates the highlight count (5 to 10)", () => {
    expect(validateAdminSetting("telegram", { ...DEFAULT_SETTINGS.telegram, maxHighlights: 7 }).ok).toBe(true);
    expect(validateAdminSetting("telegram", { ...DEFAULT_SETTINGS.telegram, maxHighlights: 4 }).ok).toBe(false);
    expect(validateAdminSetting("telegram", { ...DEFAULT_SETTINGS.telegram, maxHighlights: 11 }).ok).toBe(false);
  });

  it("refuses to send without credentials and never leaks the token in errors", async () => {
    await expect(sendTelegramMessage("hi", { env: {}, fetch: fakeTelegram() })).rejects.toThrow(/Missing: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID/);
    const bad = fakeTelegram({ ok: false, status: 401, body: { ok: false, description: `Unauthorized for ${TOKEN}` } });
    const err = await sendTelegramMessage("hi", { env: ENV, fetch: bad }).catch((e: Error) => e);
    expect((err as Error).message).toContain("HTTP 401");
    expect((err as Error).message).not.toContain(TOKEN);
    const down = await sendTelegramMessage("hi", { env: ENV, fetch: fakeTelegram({ throws: `connect failed https://api.telegram.org/bot${TOKEN}/sendMessage` }) }).catch((e: Error) => e);
    expect((down as Error).message).not.toContain(TOKEN);
  });

  it("posts HTML to the Bot API for the configured chat", async () => {
    const tg = fakeTelegram();
    await sendTelegramMessage("<b>hi</b>", { env: ENV, fetch: tg });
    expect(tg.sent[0].url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(tg.sent[0].body).toMatchObject({ chat_id: "42", text: "<b>hi</b>", parse_mode: "HTML" });
  });
});

describe("highlight selection and formatting", () => {
  it("picks the top signals by score, skips ones without a valid source link, and never pads", async () => {
    const db = await testDb();
    const ids: string[] = [];
    for (let i = 1; i <= 12; i++) ids.push(await addSignal(db, i, { url: i === 12 ? "javascript:alert(1)" : undefined }));
    const top = await selectHighlights(db, briefing(ids), 10);
    expect(top).toHaveLength(10);
    expect(top.map((h) => h.headline)).toEqual([11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map((n) => `Headline ${n}`));
    expect(top.every((h) => h.sourceUrl.startsWith("https://news.example.org/"))).toBe(true);

    const few = await selectHighlights(db, briefing(ids.slice(0, 3)), 10);
    expect(few).toHaveLength(3);
    expect(await selectHighlights(db, briefing([]), 10)).toEqual([]);
  });

  it("labels AI interpretation and falls back to the factual summary", async () => {
    const db = await testDb();
    const a = await addSignal(db, 1, { interp: "ai", why: "It shifts peer review costs." });
    const b = await addSignal(db, 2, { interp: "none", why: null });
    const [hb, ha] = await selectHighlights(db, briefing([a, b]), 10);
    expect(ha.why).toEqual({ text: "It shifts peer review costs.", kind: "ai" });
    expect(hb.why).toEqual({ text: "Publisher 2 announced a change.", kind: "summary" });
    const [msg] = formatHighlightMessages(briefing([a, b]), [ha, hb]);
    expect(msg).toContain("Why it matters (AI interpretation): </i>It shifts peer review costs.");
    expect(msg).toContain("Summary: </i>Publisher 2 announced a change.");
  });

  it("escapes source text and links each item to its source", () => {
    const h: Highlight = { id: "1", headline: "A <script> & \"B\"", why: { text: "x < y", kind: "heuristic" }, sourceName: "S&P", sourceUrl: "https://news.example.org/a?x=1&y=2", score: 1 };
    const [msg] = formatHighlightMessages(briefing(["1"]), [h], "https://radar.example.com");
    expect(msg).toContain("Market Radar · Morning briefing, 11 Dec 2026");
    expect(msg).toContain("Top 1 highlight · 37 sources reviewed");
    expect(msg).toContain("<b>1. A &lt;script&gt; &amp; &quot;B&quot;</b>");
    expect(msg).toContain("<i>Why it matters: </i>x &lt; y");
    expect(msg).toContain('<a href="https://news.example.org/a?x=1&amp;y=2">S&amp;P</a>');
    expect(msg).toContain('<a href="https://radar.example.com/intelligence">Open the full briefing</a>');
    expect(msg).not.toContain("<script>");
  });

  it("splits long digests into several messages at item boundaries", () => {
    const hs: Highlight[] = Array.from({ length: 10 }, (_, i) => ({ id: String(i), headline: "H".repeat(400), why: { text: "W".repeat(600), kind: "ai" }, sourceName: "Src", sourceUrl: `https://n.example.org/${i}`, score: 1 }));
    const msgs = formatHighlightMessages(briefing(["x"]), hs);
    expect(msgs.length).toBeGreaterThan(1);
    for (const m of msgs) expect(m.length).toBeLessThanOrEqual(4096);
    expect(msgs.join("\n").match(/<b>\d+\. /g)).toHaveLength(10);
  });
});

describe("delivery after a pipeline run", () => {
  async function setup() {
    const db = await testDb();
    await addFeed(db, "Publishing Feed", "https://feeds.example.org/pub.xml");
    const fetch = fakeFetch({
      "https://feeds.example.org/pub.xml": { contentType: "application/rss+xml", body: rss([
        { title: "Elsevier launches AI peer review assistant for journal editors", link: "https://news.example.org/elsevier-ai-review", description: longText("Elsevier launched an AI assistant for peer review."), pubDate: day(2) },
      ]) },
    });
    return { db, fetch };
  }
  const steps = async (db: Db, runId: string) => (await db.query<{ status: string; output: { status: string; reason?: string; error?: string } }>("select status, output from agent_steps where run_id = $1 and agent = 'notifier'", [runId])).rows;

  it("sends the run's highlights with real source links, once", async () => {
    const { db, fetch } = await setup();
    const tg = fakeTelegram();
    const r = await runPipeline(db, { kind: "manual", trigger: "manual", slotKey: "manual:1" }, { ...deps(fetch), now: () => NOW, telegram: { env: ENV, fetch: tg } });
    expect(r.status).toBe("succeeded");
    expect(tg.sent).toHaveLength(1);
    const text = tg.sent[0].body.text;
    expect(text).toContain("Elsevier launches AI peer review assistant");
    expect(text).toContain('href="https://news.example.org/elsevier-ai-review"');
    if (r.status === "skipped") throw new Error("unexpected");
    expect(await steps(db, r.runId)).toEqual([expect.objectContaining({ status: "ok" })]);

    const again = await notifyRunHighlights(db, r.runId, { env: ENV, fetch: tg });
    expect(again).toMatchObject({ status: "skipped" });
    expect(tg.sent).toHaveLength(1);
  });

  it("records a configuration-required skip and sends nothing when credentials are missing", async () => {
    const { db, fetch } = await setup();
    const tg = fakeTelegram();
    const r = await runPipeline(db, { kind: "manual", trigger: "manual", slotKey: "manual:1" }, { ...deps(fetch), now: () => NOW, telegram: { env: {}, fetch: tg } });
    expect(r.status).toBe("succeeded");
    expect(tg.sent).toHaveLength(0);
    if (r.status === "skipped") throw new Error("unexpected");
    const [s] = await steps(db, r.runId);
    expect(s.status).toBe("skipped");
    expect(s.output.reason).toContain("TELEGRAM_BOT_TOKEN");
  });

  it("does not fail the run when Telegram is down", async () => {
    const { db, fetch } = await setup();
    const tg = fakeTelegram({ ok: false, status: 500, body: { description: "Internal" } });
    const r = await runPipeline(db, { kind: "manual", trigger: "manual", slotKey: "manual:1" }, { ...deps(fetch), now: () => NOW, telegram: { env: ENV, fetch: tg } });
    expect(r.status).toBe("succeeded");
    if (r.status === "skipped") throw new Error("unexpected");
    const [s] = await steps(db, r.runId);
    expect(s.status).toBe("error");
    expect(s.output.error).toContain("HTTP 500");
    expect(JSON.stringify(s.output)).not.toContain(TOKEN);
  });

  it("respects the off switch, and only sends an empty-run note when asked", async () => {
    const db = await testDb();
    const tg = fakeTelegram();
    await setSetting(db, "telegram", { ...DEFAULT_SETTINGS.telegram, enabled: false });
    const off = await runPipeline(db, { kind: "manual", trigger: "manual", slotKey: "manual:1" }, { ...deps(fakeFetch({})), now: () => NOW, telegram: { env: ENV, fetch: tg } });
    expect(off.status).toBe("succeeded");
    expect(tg.sent).toHaveLength(0);

    await setSetting(db, "telegram", { ...DEFAULT_SETTINGS.telegram, enabled: true });
    const quiet = await runPipeline(db, { kind: "manual", trigger: "manual", slotKey: "manual:2" }, { ...deps(fakeFetch({})), now: () => NOW, telegram: { env: ENV, fetch: tg } });
    expect(quiet.status).toBe("succeeded");
    expect(tg.sent).toHaveLength(0);

    await setSetting(db, "telegram", { ...DEFAULT_SETTINGS.telegram, sendWhenEmpty: true });
    const r = await runPipeline(db, { kind: "manual", trigger: "manual", slotKey: "manual:3" }, { ...deps(fakeFetch({})), now: () => NOW, telegram: { env: ENV, fetch: tg } });
    if (r.status === "skipped") throw new Error("unexpected");
    expect(tg.sent).toHaveLength(1);
    expect(tg.sent[0].body.text).toContain("No new developments");
    expect((await briefingForRun(db, r.runId))?.signalIds).toEqual([]);
  });
});
