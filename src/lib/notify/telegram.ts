import type { Db } from "@/lib/db/types";
import { getSetting } from "@/lib/repo/settings";
import { safeExternalHref } from "@/lib/security/url-safety";

/**
 * Telegram delivery of briefing highlights.
 *
 * Secrets: TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are read from the server environment only.
 * They are never stored, logged or returned; error messages are scrubbed of the token.
 * Content: only stored signals that link to a real source are sent. Nothing is padded or invented.
 */

export type Env = Record<string, string | undefined>;
export type TelegramFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export const TELEGRAM_ENV = ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"] as const;
/** Telegram rejects messages over 4096 characters; leave headroom for entities. */
const MAX_MESSAGE = 3900;

export interface TelegramStatus {
  configured: boolean;
  missing: string[];
}

export function telegramStatus(env: Env = process.env): TelegramStatus {
  const missing = TELEGRAM_ENV.filter((k) => !env[k]?.trim());
  return { configured: missing.length === 0, missing };
}

export class TelegramError extends Error {
  constructor(message: string, readonly kind: "not_configured" | "api" | "network") {
    super(message);
  }
}

function credentials(env: Env) {
  const st = telegramStatus(env);
  if (!st.configured) throw new TelegramError(`Telegram is not configured. Missing: ${st.missing.join(", ")}`, "not_configured");
  return { token: env.TELEGRAM_BOT_TOKEN!.trim(), chatId: env.TELEGRAM_CHAT_ID!.trim() };
}

const scrub = (s: string, token: string) => (token ? s.split(token).join("<token>") : s);

/** Sends one HTML-formatted message. Throws TelegramError with a message that never contains the token. */
export async function sendTelegramMessage(text: string, opts: { env?: Env; fetch?: TelegramFetch } = {}): Promise<void> {
  const { token, chatId } = credentials(opts.env ?? process.env);
  const doFetch: TelegramFetch = opts.fetch ?? ((url, init) => fetch(url, init));
  let res: Awaited<ReturnType<TelegramFetch>>;
  try {
    res = await doFetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML", link_preview_options: { is_disabled: true } }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    throw new TelegramError(`Could not reach Telegram: ${scrub((e as Error).message, token)}`, "network");
  }
  if (!res.ok) {
    let description = `HTTP ${res.status}`;
    try {
      const j = (await res.json()) as { description?: unknown };
      if (typeof j?.description === "string") description = `${description}: ${j.description}`;
    } catch {
      // keep the status only
    }
    throw new TelegramError(`Telegram rejected the message (${scrub(description, token).slice(0, 300)})`, "api");
  }
}

// ───────────────────────── Highlights ─────────────────────────

export interface Highlight {
  id: string;
  headline: string;
  /** Interpretation text and where it came from; or a factual summary when no interpretation exists. */
  why: { text: string; kind: "ai" | "heuristic" | "summary" } | null;
  sourceName: string;
  sourceUrl: string;
  score: number;
}

export interface BriefingRef {
  id: string;
  kind: string;
  briefingDate: string;
  status: string;
  sourcesReviewed: number;
  signalIds: string[];
}

/** The briefing a run produced, if any. */
export async function briefingForRun(db: Db, runId: string): Promise<BriefingRef | null> {
  const r = (await db.query<{ id: string; kind: string; briefing_date: string | Date; status: string; sources_reviewed: number; signal_ids: string[] }>(
    "select id, kind, briefing_date, status, sources_reviewed, signal_ids from briefings where run_id = $1 order by created_at desc limit 1", [runId],
  )).rows[0];
  return r ? toRef(r) : null;
}

export async function latestBriefing(db: Db): Promise<BriefingRef | null> {
  const r = (await db.query<{ id: string; kind: string; briefing_date: string | Date; status: string; sources_reviewed: number; signal_ids: string[] }>(
    "select id, kind, briefing_date, status, sources_reviewed, signal_ids from briefings order by created_at desc limit 1",
  )).rows[0];
  return r ? toRef(r) : null;
}

function toRef(r: { id: string; kind: string; briefing_date: string | Date; status: string; sources_reviewed: number; signal_ids: string[] }): BriefingRef {
  const d = r.briefing_date instanceof Date ? r.briefing_date.toISOString().slice(0, 10) : String(r.briefing_date).slice(0, 10);
  return { id: r.id, kind: r.kind, briefingDate: d, status: r.status, sourcesReviewed: Number(r.sources_reviewed), signalIds: r.signal_ids ?? [] };
}

const firstSentence = (s: string) => {
  const t = s.replace(/\s+/g, " ").trim();
  const m = t.match(/^(.{20,}?[.!?])\s/);
  return m ? m[1] : t;
};

/** Top signals of a briefing by overall score. Only signals with a valid source link are returned. */
export async function selectHighlights(db: Db, briefing: BriefingRef, max: number): Promise<Highlight[]> {
  if (!briefing.signalIds.length) return [];
  const rows = (await db.query<{
    id: string; curated_headline: string | null; original_headline: string; why_it_matters: string | null; interpretation_source: string;
    factual_summary: string; source_name: string; source_url: string; overall_score: string | number;
  }>(
    `select id, curated_headline, original_headline, why_it_matters, interpretation_source, factual_summary, source_name, source_url, overall_score
       from market_signals where id = any($1::uuid[]) order by overall_score desc, discovered_at desc`,
    [briefing.signalIds],
  )).rows;
  const out: Highlight[] = [];
  for (const r of rows) {
    const href = safeExternalHref(r.source_url);
    if (!href) continue;
    const interp = r.why_it_matters?.trim();
    const summary = r.factual_summary?.trim();
    const why: Highlight["why"] = interp && r.interpretation_source !== "none"
      ? { text: interp, kind: r.interpretation_source === "ai" ? "ai" : "heuristic" }
      : summary ? { text: firstSentence(summary), kind: "summary" } : null;
    out.push({ id: r.id, headline: (r.curated_headline?.trim() || r.original_headline).trim(), why, sourceName: r.source_name, sourceUrl: href, score: Number(r.overall_score) });
    if (out.length >= max) break;
  }
  return out;
}

// ───────────────────────── Formatting ─────────────────────────

export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const clip = (s: string, n: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= n ? t : `${t.slice(0, n - 1).trimEnd()}…`;
};

const KIND_LABEL: Record<string, string> = { morning: "Morning briefing", evening: "Evening briefing", manual: "Briefing", initial: "First briefing" };

function formatDate(iso: string) {
  const d = new Date(`${iso}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(d);
}

function formatItem(h: Highlight, n: number): string {
  const lines = [`<b>${n}. ${escapeHtml(clip(h.headline, 180))}</b>`];
  if (h.why) {
    const label = h.why.kind === "ai" ? "Why it matters (AI interpretation): " : h.why.kind === "heuristic" ? "Why it matters: " : "Summary: ";
    lines.push(`<i>${label}</i>${escapeHtml(clip(h.why.text, 240))}`);
  }
  lines.push(`<a href="${escapeHtml(h.sourceUrl)}">${escapeHtml(clip(h.sourceName || "Source", 60))}</a>`);
  return lines.join("\n");
}

/**
 * Formats highlights as one or more Telegram HTML messages (split at item boundaries, never mid-item).
 * Returns no messages when there is nothing to send.
 */
export function formatHighlightMessages(briefing: BriefingRef, highlights: Highlight[], appUrl?: string | null): string[] {
  if (!highlights.length) return [];
  const header = `<b>Market Radar · ${escapeHtml(KIND_LABEL[briefing.kind] ?? "Briefing")}, ${escapeHtml(formatDate(briefing.briefingDate))}</b>\n`
    + `Top ${highlights.length} ${highlights.length === 1 ? "highlight" : "highlights"} · ${briefing.sourcesReviewed} sources reviewed`;
  const app = appUrl ? safeExternalHref(appUrl) : null;
  const footer = app ? `<a href="${escapeHtml(new URL("/intelligence", app).toString())}">Open the full briefing</a>` : "";
  const messages: string[] = [];
  let cur = header;
  highlights.forEach((h, i) => {
    const item = formatItem(h, i + 1);
    if (cur.length + item.length + 2 > MAX_MESSAGE) {
      messages.push(cur);
      cur = item;
    } else {
      cur += `\n\n${item}`;
    }
  });
  if (footer) {
    if (cur.length + footer.length + 2 > MAX_MESSAGE) {
      messages.push(cur);
      cur = footer;
    } else cur += `\n\n${footer}`;
  }
  messages.push(cur);
  return messages;
}

export function noDevelopmentsMessage(briefing: BriefingRef): string {
  return `<b>Market Radar · ${escapeHtml(KIND_LABEL[briefing.kind] ?? "Briefing")}, ${escapeHtml(formatDate(briefing.briefingDate))}</b>\nNo new developments this run (${briefing.sourcesReviewed} sources reviewed).`;
}

// ───────────────────────── Delivery ─────────────────────────

export interface NotifyDeps {
  env?: Env;
  fetch?: TelegramFetch;
}

export type NotifyResult =
  | { status: "sent"; highlights: number; messages: number; briefingId: string }
  | { status: "skipped"; reason: string }
  | { status: "error"; error: string };

/** Sends a briefing's highlights. Does not record anything; see notifyRunHighlights for the pipeline hook. */
export async function sendBriefingHighlights(db: Db, briefing: BriefingRef, deps: NotifyDeps = {}, opts: { force?: boolean } = {}): Promise<NotifyResult> {
  const env = deps.env ?? process.env;
  const settings = await getSetting(db, "telegram");
  if (!opts.force && !settings.enabled) return { status: "skipped", reason: "Telegram highlights are turned off" };
  const st = telegramStatus(env);
  if (!st.configured) return { status: "skipped", reason: `Telegram is not configured (missing ${st.missing.join(", ")})` };
  const highlights = await selectHighlights(db, briefing, settings.maxHighlights);
  let messages = formatHighlightMessages(briefing, highlights, env.APP_BASE_URL);
  if (!messages.length) {
    if (!settings.sendWhenEmpty && !opts.force) return { status: "skipped", reason: "No source-backed highlights in this briefing" };
    messages = [noDevelopmentsMessage(briefing)];
  }
  try {
    for (const m of messages) await sendTelegramMessage(m, { env, fetch: deps.fetch });
  } catch (e) {
    return { status: "error", error: (e as Error).message };
  }
  return { status: "sent", highlights: highlights.length, messages: messages.length, briefingId: briefing.id };
}

/**
 * Pipeline hook: after a run finishes, send its briefing's highlights once.
 * Never throws and never changes the run's status. The outcome is recorded as an agent step.
 */
export async function notifyRunHighlights(db: Db, runId: string, deps: NotifyDeps = {}): Promise<NotifyResult> {
  let result: NotifyResult;
  try {
    const already = (await db.query("select 1 from agent_steps where run_id = $1 and agent = 'notifier' and step = 'telegram' and status = 'ok' limit 1", [runId])).rows.length;
    if (already) return { status: "skipped", reason: "Highlights already sent for this run" };
    const briefing = await briefingForRun(db, runId);
    result = briefing ? await sendBriefingHighlights(db, briefing, deps) : { status: "skipped", reason: "The run produced no briefing" };
  } catch (e) {
    result = { status: "error", error: (e as Error).message };
  }
  const stepStatus = result.status === "sent" ? "ok" : result.status === "skipped" ? "skipped" : "error";
  await db.query(
    "insert into agent_steps(run_id, agent, step, status, output, started_at, finished_at) values ($1, 'notifier', 'telegram', $2, $3, now(), now())",
    [runId, stepStatus, JSON.stringify(result)],
  ).catch(() => undefined);
  return result;
}
