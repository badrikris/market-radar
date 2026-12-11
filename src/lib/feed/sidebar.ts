import type { Db } from "@/lib/db/types";
import { THEMES } from "@/lib/config/taxonomy";
import { unreadCount } from "./service";

/** Discovery data for the Market Feed sidebars. All counts come from stored signals; nothing is synthesised. */
export interface SidebarData {
  trendingThemes: { slug: string; name: string; count: number }[];
  companies: { name: string; count: number }[];
  technologies: { name: string; count: number; previous: number }[];
  recommended: { kind: "organisation" | "theme"; value: string; label: string; reason: string }[];
  discovery: { id: string; headline: string; sourceName: string; sourceUrl: string; reason: string } | null;
  today: { read: number; opened: number; saved: number };
  follows: { organisation: string[]; theme: { slug: string; name: string }[]; technology: string[] };
  unread: number;
}

const BLOCKED = "not (s.source_name = any(coalesce((select blocked_sources from user_preferences where user_id = $1), '{}')))";

export async function getSidebar(db: Db, userId: string, timeZone = "Asia/Kolkata"): Promise<SidebarData> {
  const labels: Record<string, string> = Object.fromEntries(Object.entries(THEMES).map(([k, v]) => [k, v.name]));
  for (const t of (await db.query<{ slug: string; name: string }>("select slug, name from themes")).rows) labels[t.slug] = t.name;
  const label = (slug: string) => labels[slug] ?? slug.replace(/_/g, " ");

  const [themeRows, signalThemeRows, companies, tech, follows, today, unread] = await Promise.all([
    db.query<{ slug: string; name: string; n: number }>(
      `select t.slug, t.name, count(*)::int as n from theme_signals ts join themes t on t.id = ts.theme_id join market_signals s on s.id = ts.signal_id
        where s.discovered_at > now() - interval '7 days' and ts.relation = 'supporting' group by t.slug, t.name order by n desc, t.name limit 6`),
    db.query<{ slug: string; n: number }>(
      `select x as slug, count(*)::int as n from market_signals s, unnest(s.themes) x
        where s.discovered_at > now() - interval '7 days' group by x order by n desc, x limit 6`),
    db.query<{ name: string; n: number }>(
      `select x as name, count(*)::int as n from market_signals s, unnest(s.organisations) x
        where s.discovered_at > now() - interval '7 days' group by x order by n desc, x limit 6`),
    db.query<{ name: string; n: number; prev: number }>(
      `select x as name, count(*) filter (where s.discovered_at > now() - interval '7 days')::int as n,
              count(*) filter (where s.discovered_at <= now() - interval '7 days')::int as prev
         from market_signals s, unnest(s.technologies) x
        where s.discovered_at > now() - interval '28 days' group by x
       having count(*) filter (where s.discovered_at > now() - interval '7 days') > 0
        order by (count(*) filter (where s.discovered_at > now() - interval '7 days'))::float / (1 + count(*) filter (where s.discovered_at <= now() - interval '7 days')) desc, x limit 6`),
    db.query<{ kind: string; value: string }>("select kind, value from user_interests where user_id = $1 and origin = 'explicit' order by value", [userId]),
    db.query<{ read: number; opened: number; saved: number }>(
      `select count(*) filter (where confirmed_read_at >= d)::int as read,
              count(*) filter (where opened_at >= d and reading_status = 'opened')::int as opened,
              count(*) filter (where saved and saved_at >= d)::int as saved
         from user_signal_states, (select (date_trunc('day', now() at time zone $2) at time zone $2) as d) day
        where user_id = $1`,
      [userId, timeZone],
    ),
    unreadCount(db, userId),
  ]);

  const followed = { organisation: [] as string[], theme: [] as { slug: string; name: string }[], technology: [] as string[] };
  for (const f of follows.rows) {
    if (f.kind === "organisation") followed.organisation.push(f.value);
    else if (f.kind === "theme") followed.theme.push({ slug: f.value, name: label(f.value) });
    else if (f.kind === "technology") followed.technology.push(f.value);
  }

  const trendingThemes = themeRows.rows.length
    ? themeRows.rows.map((r) => ({ slug: r.slug, name: r.name, count: r.n }))
    : signalThemeRows.rows.map((r) => ({ slug: r.slug, name: label(r.slug), count: r.n }));

  // Recommended topics: strategically important organisations and active themes that the user does not follow.
  const followedOrgs = new Set(followed.organisation);
  const followedThemes = new Set(followed.theme.map((t) => t.slug));
  const recOrgs = (await db.query<{ name: string; n: number }>(
    `select o.name, count(s.id)::int as n from organisations o join market_signals s on o.name = any(s.organisations) and s.discovered_at > now() - interval '30 days'
      where o.strategic_importance >= 4 and not (o.name = any($1::text[])) group by o.name, o.strategic_importance order by o.strategic_importance desc, n desc limit 3`,
    [[...followedOrgs]],
  )).rows;
  const recThemes = (await db.query<{ slug: string; n: number }>(
    `select x as slug, count(*)::int as n from market_signals s, unnest(s.themes) x
      where s.discovered_at > now() - interval '30 days' and (s.relevance_score >= 4 or s.impact_score >= 4) and not (x = any($1::text[]))
      group by x order by n desc limit 3`,
    [[...followedThemes]],
  )).rows;
  const recommended: SidebarData["recommended"] = [
    ...recThemes.map((t) => ({ kind: "theme" as const, value: t.slug, label: label(t.slug), reason: `${t.n} high-impact signal${t.n === 1 ? "" : "s"} in 30 days` })),
    ...recOrgs.map((o) => ({ kind: "organisation" as const, value: o.name, label: o.name, reason: `Strategically important · ${o.n} signal${o.n === 1 ? "" : "s"} in 30 days` })),
  ].slice(0, 5);

  // One unexpected discovery: the best eligible adjacent or non-publishing signal the user has not consumed.
  const disc = (await db.query<{ id: string; headline: string; source_name: string; source_url: string; is_adjacent: boolean }>(
    `select s.id, coalesce(s.curated_headline, s.original_headline) as headline, s.source_name, s.source_url, s.is_adjacent
       from market_signals s
      where (s.is_adjacent or s.industry <> 'scholarly_publishing') and s.discovered_at > now() - interval '14 days' and ${BLOCKED}
        and not exists (select 1 from user_signal_states u where u.user_id = $1 and u.signal_id = s.id and (u.archived_at is not null or u.dismissed or u.reading_status <> 'unread'))
      order by s.overall_score desc, s.discovered_at desc limit 1`,
    [userId],
  )).rows[0];

  return {
    trendingThemes,
    companies: companies.rows.map((r) => ({ name: r.name, count: r.n })),
    technologies: tech.rows.map((r) => ({ name: r.name, count: r.n, previous: r.prev })),
    recommended,
    discovery: disc ? { id: disc.id, headline: disc.headline, sourceName: disc.source_name, sourceUrl: disc.source_url, reason: disc.is_adjacent ? "Innovation from an adjacent industry." : "Outside scholarly publishing, to broaden your perspective." } : null,
    today: today.rows[0] ?? { read: 0, opened: 0, saved: 0 },
    follows: followed,
    unread,
  };
}
