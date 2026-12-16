import type { Db } from "@/lib/db/types";
import { AuthError, type SessionUser } from "@/lib/auth/users";
import { getAllSettings, getSetting, setSetting } from "@/lib/repo/settings";
import { THEMES, TECHNOLOGIES } from "@/lib/config/taxonomy";
import type { SettingKey } from "@/lib/config/defaults";
import { resolveAi } from "@/lib/ai/gateway";
import { resolveSearch } from "@/lib/search/providers";
import { nextSlot } from "@/lib/pipeline/scheduler";
import { telegramStatus } from "@/lib/notify/telegram";
import {
  envPresence, roleChangeProblem, validateAdminSetting, type PreferencesPatch,
  type OrganisationInput, type OrganisationPatch, type SourceInput, type SourcePatch,
} from "./validation";
import type { z } from "zod";

/** Database operations behind /api/me and /api/admin. No server-only import so tests can call them directly. */

/** Rendered by route() as a JSON error with this status (it extends AuthError, which route() already handles). */
export class ServiceError extends AuthError {
  constructor(status: number, message: string) {
    super(message, status);
  }
}

const slugify = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "org";

// ───────────────────────── Personal ─────────────────────────

export interface MeResponse {
  user: { id: string; email: string; name: string; role: "admin" | "user" };
  preferences: { archiveMode: "on_open" | "on_mark_read" | "on_confirm"; explorationLevel: number; compactMode: boolean; notifications: { briefing: boolean; material_updates: boolean }; recommendationsResetAt: string | null };
  follows: { organisation: string[]; theme: string[]; technology: string[]; product: string[] };
  blockedSources: string[];
  assignedProducts: string[];
  options: {
    products: { name: string; description: string }[];
    organisations: { name: string; orgType: string; onWatchlist: boolean }[];
    themes: { slug: string; name: string }[];
    technologies: string[];
    sources: string[];
  };
}

/** The signed-in user's own settings. Reading history is never part of this or any other response. */
export async function getMe(db: Db, user: Pick<SessionUser, "id">): Promise<MeResponse> {
  await db.query("insert into user_preferences(user_id) values ($1) on conflict do nothing", [user.id]);
  const [u, prefs, interests, orgs, themes, tech, sources, orgContext] = await Promise.all([
    db.query<{ id: string; email: string; name: string; role: "admin" | "user"; assigned_products: string[] }>("select id, email, name, role, assigned_products from users where id = $1", [user.id]),
    db.query<{ archive_mode: MeResponse["preferences"]["archiveMode"]; exploration_level: number; compact_mode: boolean; notifications: Record<string, boolean>; blocked_sources: string[]; recommendations_reset_at: string | null }>(
      "select archive_mode, exploration_level, compact_mode, notifications, blocked_sources, recommendations_reset_at from user_preferences where user_id = $1", [user.id]),
    db.query<{ kind: string; value: string }>("select kind, value from user_interests where user_id = $1 and origin = 'explicit' order by value", [user.id]),
    db.query<{ name: string; org_type: string; on_watchlist: boolean }>("select name, org_type, on_watchlist from organisations where not discovered or on_watchlist order by name"),
    db.query<{ slug: string; name: string }>("select slug, name from themes order by name"),
    db.query<{ value: string }>("select value from watchlists where kind = 'technology' and active order by value"),
    db.query<{ name: string }>("select distinct name from sources order by name"),
    getSetting(db, "org_context"),
  ]);
  if (!u.rows[0]) throw new ServiceError(404, "User not found");
  const p = prefs.rows[0];
  const follows: MeResponse["follows"] = { organisation: [], theme: [], technology: [], product: [] };
  for (const i of interests.rows) if (i.kind in follows) follows[i.kind as keyof typeof follows].push(i.value);
  const themeMap = new Map<string, string>(Object.entries(THEMES).map(([k, v]) => [k, v.name]));
  for (const t of themes.rows) themeMap.set(t.slug, t.name);
  const techs = new Set<string>([...tech.rows.map((t) => t.value), ...Object.keys(TECHNOLOGIES)]);
  return {
    user: { id: u.rows[0].id, email: u.rows[0].email, name: u.rows[0].name, role: u.rows[0].role },
    preferences: {
      archiveMode: p.archive_mode,
      explorationLevel: Number(p.exploration_level),
      compactMode: p.compact_mode,
      notifications: { briefing: p.notifications?.briefing !== false, material_updates: p.notifications?.material_updates !== false },
      recommendationsResetAt: p.recommendations_reset_at,
    },
    follows,
    blockedSources: p.blocked_sources ?? [],
    assignedProducts: u.rows[0].assigned_products,
    options: {
      products: orgContext.products.map((x) => ({ name: x.name, description: x.description })),
      organisations: orgs.rows.map((o) => ({ name: o.name, orgType: o.org_type, onWatchlist: o.on_watchlist })),
      themes: [...themeMap].map(([slug, name]) => ({ slug, name })).sort((a, b) => a.name.localeCompare(b.name)),
      technologies: [...techs].sort((a, b) => a.localeCompare(b)),
      sources: sources.rows.map((s) => s.name),
    },
  };
}

export async function updatePreferences(db: Db, userId: string, patch: PreferencesPatch) {
  await db.query("insert into user_preferences(user_id) values ($1) on conflict do nothing", [userId]);
  if (patch.assignedProducts) {
    const valid = new Set((await getSetting(db, "org_context")).products.map((p) => p.name));
    const bad = patch.assignedProducts.filter((p) => !valid.has(p));
    if (bad.length) throw new ServiceError(400, `Unknown product: ${bad.join(", ")}`);
    await db.query("update users set assigned_products = $2 where id = $1", [userId, [...new Set(patch.assignedProducts)]]);
  }
  const sets: string[] = [];
  const params: unknown[] = [userId];
  const add = (col: string, v: unknown) => {
    params.push(v);
    sets.push(`${col} = $${params.length}`);
  };
  if (patch.archiveMode) add("archive_mode", patch.archiveMode);
  if (patch.explorationLevel !== undefined) add("exploration_level", Math.round(patch.explorationLevel * 100) / 100);
  if (patch.compactMode !== undefined) add("compact_mode", patch.compactMode);
  if (patch.notifications) {
    params.push(JSON.stringify(patch.notifications));
    sets.push(`notifications = notifications || $${params.length}::jsonb`);
  }
  if (sets.length) await db.query(`update user_preferences set ${sets.join(", ")}, updated_at = now() where user_id = $1`, params);
}

// ───────────────────────── Organisations ─────────────────────────

export async function listOrganisations(db: Db) {
  return (await db.query(
    `select id, name, slug, aliases, org_type, website, logo_url, strategic_importance, on_watchlist, discovered, discovered_at, notes, created_at
       from organisations order by discovered desc, on_watchlist desc, strategic_importance desc, name`,
  )).rows;
}

export async function createOrganisation(db: Db, o: z.output<typeof OrganisationInput>) {
  const dupe = (await db.query("select 1 from organisations where lower(name) = lower($1) or slug = $2", [o.name, slugify(o.name)])).rows.length;
  if (dupe) throw new ServiceError(409, "An organisation with this name already exists");
  const r = await db.query<{ id: string }>(
    `insert into organisations(name, slug, aliases, org_type, website, logo_url, strategic_importance, on_watchlist, notes)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
    [o.name, slugify(o.name), o.aliases, o.orgType, o.website, o.logoUrl, o.strategicImportance, o.onWatchlist, o.notes ?? null],
  );
  return { id: r.rows[0].id };
}

export async function updateOrganisation(db: Db, id: string, o: z.output<typeof OrganisationPatch>) {
  const map: Record<string, [string, unknown]> = {};
  let aliases = o.aliases;
  if (o.name !== undefined) {
    map.name = ["name", o.name];
    map.slug = ["slug", slugify(o.name)];
    // Keep the old name as an alias so signals stored under it still count for this organisation.
    const prev = (await db.query<{ name: string; aliases: string[] }>("select name, aliases from organisations where id = $1", [id])).rows[0];
    if (prev && prev.name !== o.name) {
      const base = aliases ?? prev.aliases;
      aliases = base.some((a) => a.toLowerCase() === prev.name.toLowerCase()) ? base : [...base, prev.name];
      // Carry follows over to the new name.
      await db.query(
        `update user_interests ui set value = $2 where kind = 'organisation' and value = $1
           and not exists (select 1 from user_interests x where x.user_id = ui.user_id and x.kind = 'organisation' and x.value = $2 and x.origin = ui.origin)`,
        [prev.name, o.name],
      );
    }
  }
  if (aliases !== undefined) map.aliases = ["aliases", aliases];
  if (o.orgType !== undefined) map.org_type = ["org_type", o.orgType];
  if (o.website !== undefined) map.website = ["website", o.website];
  if (o.logoUrl !== undefined) map.logo_url = ["logo_url", o.logoUrl];
  if (o.strategicImportance !== undefined) map.si = ["strategic_importance", o.strategicImportance];
  if (o.onWatchlist !== undefined) map.ow = ["on_watchlist", o.onWatchlist];
  if (o.notes !== undefined) map.notes = ["notes", o.notes];
  if (o.approve) {
    map.discovered = ["discovered", false];
    map.ow = ["on_watchlist", true];
  }
  return updateRow(db, "organisations", id, Object.values(map));
}

// ───────────────────────── Sources ─────────────────────────

export async function listSources(db: Db) {
  return (await db.query(
    `select id, name, kind, url, homepage, category, reliability, active, discovered, fetch_interval_minutes,
            last_fetched_at, last_success_at, last_error, consecutive_failures, created_at
       from sources order by discovered desc, active desc, name`,
  )).rows;
}

export async function createSource(db: Db, s: z.output<typeof SourceInput>) {
  const dupe = (await db.query("select 1 from sources where url = $1", [s.url])).rows.length;
  if (dupe) throw new ServiceError(409, "A source with this URL already exists");
  const r = await db.query<{ id: string }>(
    "insert into sources(name, kind, url, homepage, category, reliability, active, fetch_interval_minutes) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id",
    [s.name, s.kind, s.url, s.homepage, s.category, s.reliability, s.active, s.fetchIntervalMinutes],
  );
  return { id: r.rows[0].id };
}

export async function updateSource(db: Db, id: string, s: z.output<typeof SourcePatch>) {
  const cols: [string, unknown][] = [];
  if (s.name !== undefined) cols.push(["name", s.name]);
  if (s.kind !== undefined) cols.push(["kind", s.kind]);
  if (s.url !== undefined) cols.push(["url", s.url]);
  if (s.homepage !== undefined) cols.push(["homepage", s.homepage]);
  if (s.category !== undefined) cols.push(["category", s.category]);
  if (s.reliability !== undefined) cols.push(["reliability", s.reliability]);
  if (s.fetchIntervalMinutes !== undefined) cols.push(["fetch_interval_minutes", s.fetchIntervalMinutes]);
  if (s.approve) {
    cols.push(["discovered", false]);
    cols.push(["active", true]);
  } else if (s.active !== undefined) cols.push(["active", s.active]);
  if (s.resetFailures) {
    cols.push(["consecutive_failures", 0]);
    cols.push(["last_error", null]);
  }
  return updateRow(db, "sources", id, cols);
}

export async function sourcesHealth(db: Db) {
  const rows = (await db.query<{
    id: string; name: string; kind: string; url: string; category: string; reliability: string; active: boolean; discovered: boolean;
    last_fetched_at: string | null; last_success_at: string | null; last_error: string | null; consecutive_failures: number; recent_errors: number; articles_7d: number;
  }>(
    `select s.id, s.name, s.kind, s.url, s.category, s.reliability, s.active, s.discovered, s.last_fetched_at, s.last_success_at, s.last_error, s.consecutive_failures,
            (select count(*)::int from agent_errors e where e.source_id = s.id and e.created_at > now() - interval '7 days') as recent_errors,
            (select count(*)::int from articles a where a.source_id = s.id and a.discovered_at > now() - interval '7 days') as articles_7d
       from sources s order by s.active desc, s.consecutive_failures desc, s.name`,
  )).rows;
  const health = (r: (typeof rows)[number]) =>
    !r.active ? "inactive" : r.consecutive_failures >= 3 ? "failing" : r.consecutive_failures > 0 ? "degraded" : r.last_success_at ? "healthy" : "never_fetched";
  const sources = rows.map((r) => ({ ...r, health: health(r) }));
  const summary = { total: sources.length, active: 0, healthy: 0, degraded: 0, failing: 0, never_fetched: 0, inactive: 0 } as Record<string, number>;
  for (const s of sources) {
    summary[s.health]++;
    if (s.active) summary.active++;
  }
  return { summary, sources };
}

// ───────────────────────── Watchlists ─────────────────────────

export async function listWatchlists(db: Db) {
  return (await db.query("select id, kind, value, active, created_at from watchlists order by kind, value")).rows;
}

export async function createWatchlist(db: Db, w: { kind: string; value: string; active: boolean }, userId: string) {
  const r = await db.query<{ id: string }>("insert into watchlists(kind, value, active, created_by) values ($1,$2,$3,$4) on conflict (kind, value) do nothing returning id", [w.kind, w.value, w.active, userId]);
  if (!r.rows[0]) throw new ServiceError(409, "This entry already exists");
  return { id: r.rows[0].id };
}

// ───────────────────────── Users ─────────────────────────

/** Directory for administrators: identity and role only. Reading history and annotations are never included. */
export async function listUsers(db: Db) {
  return (await db.query<{ id: string; email: string; name: string; role: string; created_at: string; last_seen_at: string | null }>(
    "select id, email, name, role, created_at, last_seen_at from users order by role, lower(name), email",
  )).rows;
}

export async function setUserRole(db: Db, targetId: string, role: "admin" | "user") {
  return db.tx(async (tx) => {
    // Lock admin rows so two concurrent demotions cannot remove the last administrator.
    const admins = (await tx.query<{ id: string }>("select id from users where role = 'admin' for update")).rows;
    const target = (await tx.query<{ role: "admin" | "user" }>("select role from users where id = $1", [targetId])).rows[0];
    if (!target) throw new ServiceError(404, "User not found");
    const problem = roleChangeProblem(target.role, role, admins.length);
    if (problem) throw new ServiceError(409, problem);
    await tx.query("update users set role = $2 where id = $1", [targetId, role]);
    return { id: targetId, role };
  });
}

// ───────────────────────── Settings ─────────────────────────

/** All admin settings plus environment presence (names only, never values) and the next scheduled run. */
export async function adminSettingsView(db: Db, env: NodeJS.ProcessEnv = process.env) {
  const settings = await getAllSettings(db);
  const meta = (await db.query<{ key: string; updated_at: string; updated_by_name: string | null }>(
    "select a.key, a.updated_at, coalesce(nullif(u.name, ''), u.email) as updated_by_name from app_settings a left join users u on u.id = a.updated_by where a.key <> 'pipeline_lock'",
  )).rows;
  const ai = resolveAi(settings.ai, env).status;
  const search = resolveSearch(settings.search.provider, env);
  return {
    settings,
    updated: Object.fromEntries(meta.map((m) => [m.key, { at: m.updated_at, by: m.updated_by_name }])),
    env: { ai: envPresence("ai", env), search: envPresence("search", env), runtime: envPresence("runtime", env), telegram: envPresence("telegram", env) },
    telegramStatus: telegramStatus(env),
    aiStatus: { provider: ai.provider, configured: ai.configured, missing: ai.missing, embedder: ai.embedder, semanticEmbeddings: ai.semanticEmbeddings },
    searchStatus: { provider: settings.search.provider, configured: !!search.search, missing: search.missing },
    nextRunAt: nextSlot(new Date(), settings.schedule)?.scheduledFor.toISOString() ?? null,
    schedulerMode: env.SCHEDULER_MODE ?? "worker",
  };
}

export async function updateAdminSetting(db: Db, key: SettingKey, value: unknown, userId: string) {
  const v = validateAdminSetting(key, value);
  if (!v.ok) throw new ServiceError(400, v.issues.join("; "));
  return setSetting(db, key, v.value, userId);
}

// ───────────────────────── Runs ─────────────────────────

export async function listRuns(db: Db, limit = 50) {
  return (await db.query(
    `select r.id, r.slot_key, r.kind, r.trigger, r.status, r.attempt, r.scheduled_for, r.started_at, r.finished_at, r.heartbeat_at,
            r.lookback_from, r.lookback_to, r.pieces, r.stats, r.est_tokens, r.est_cost_usd, r.error, r.created_at,
            coalesce(nullif(u.name, ''), u.email) as triggered_by_name,
            (select count(*)::int from agent_errors e where e.run_id = r.id) as error_count
       from agent_runs r left join users u on u.id = r.triggered_by
      order by r.created_at desc limit $1`,
    [Math.min(200, Math.max(1, limit))],
  )).rows;
}

export async function runDetail(db: Db, id: string) {
  const run = (await db.query(
    `select r.*, coalesce(nullif(u.name, ''), u.email) as triggered_by_name from agent_runs r left join users u on u.id = r.triggered_by where r.id = $1`,
    [id],
  )).rows[0];
  if (!run) throw new ServiceError(404, "Run not found");
  const [steps, errors, briefing] = await Promise.all([
    db.query(
      `select id, agent, step, status, subject_id, tokens, cost_usd, started_at, finished_at,
              case when status = 'error' then output else null end as error_output
         from agent_steps where run_id = $1 order by started_at, id limit 1000`,
      [id],
    ),
    db.query(
      `select e.id, e.agent, e.message, e.detail, e.created_at, e.source_id, s.name as source_name
         from agent_errors e left join sources s on s.id = e.source_id where e.run_id = $1 order by e.created_at limit 500`,
      [id],
    ),
    db.query("select id, status, briefing_date, new_signals, updated_signals, significant_insights from briefings where run_id = $1 order by created_at desc limit 1", [id]),
  ]);
  const byAgent = new Map<string, { agent: string; steps: number; errors: number; tokens: number; cost: number }>();
  for (const s of steps.rows as { agent: string; status: string; tokens: number; cost_usd: number }[]) {
    const a = byAgent.get(s.agent) ?? { agent: s.agent, steps: 0, errors: 0, tokens: 0, cost: 0 };
    a.steps++;
    if (s.status === "error") a.errors++;
    a.tokens += Number(s.tokens);
    a.cost += Number(s.cost_usd);
    byAgent.set(s.agent, a);
  }
  return { run, steps: steps.rows, errors: errors.rows, agents: [...byAgent.values()], briefing: briefing.rows[0] ?? null };
}

// ───────────────────────── Helpers ─────────────────────────

const TABLES = new Set(["organisations", "sources", "watchlists"]);

async function updateRow(db: Db, table: string, id: string, cols: [string, unknown][]) {
  if (!TABLES.has(table)) throw new Error("bad table");
  if (!cols.length) return { id };
  const sets = cols.map(([c], i) => `${c} = $${i + 2}`).join(", ");
  try {
    const r = await db.query<{ id: string }>(`update ${table} set ${sets} where id = $1 returning id`, [id, ...cols.map(([, v]) => v)]);
    if (!r.rows[0]) throw new ServiceError(404, "Not found");
  } catch (e) {
    if ((e as { code?: string }).code === "23505" || /unique|duplicate/i.test((e as Error).message)) throw new ServiceError(409, "Another entry already uses this name or URL");
    throw e;
  }
  return { id };
}

export async function updateWatchlist(db: Db, id: string, w: { value?: string; active?: boolean }) {
  const cols: [string, unknown][] = [];
  if (w.value !== undefined) cols.push(["value", w.value]);
  if (w.active !== undefined) cols.push(["active", w.active]);
  return updateRow(db, "watchlists", id, cols);
}

export async function deleteRow(db: Db, table: "organisations" | "sources" | "watchlists", id: string) {
  if (!TABLES.has(table)) throw new Error("bad table");
  const r = await db.query(`delete from ${table} where id = $1 returning id`, [id]);
  if (!r.rows.length) throw new ServiceError(404, "Not found");
  return { deleted: true };
}

export const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
