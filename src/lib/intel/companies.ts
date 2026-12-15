import type { Db } from "@/lib/db/types";
import { getCompanyIntel, plain, safeLinks, type CompanyIntel, type SignalRef } from "./queries";

/**
 * Read model for the Company Profiles page. Everything here is counted or selected from collected
 * signals and the organisations table; nothing is generated. Signals match an organisation by name
 * (market_signals.organisations, GIN-indexed), the same rule the rest of the app uses.
 */

export interface CompanyListItem {
  id: string;
  name: string;
  slug: string;
  org_type: string;
  website: string | null;
  logo_url: string | null;
  strategic_importance: number;
  on_watchlist: boolean;
  discovered: boolean;
  following: boolean;
  signals_total: number;
  signals_90d: number;
  latest: SignalRef | null;
  themes: string[];
  stages: string[];
}

export interface CompanyProfile extends CompanyIntel {
  organisation: CompanyIntel["organisation"] & { on_watchlist: boolean; discovered: boolean; discovered_at: string | null };
  stats: { signals_total: number; signals_90d: number; first_seen: string | null; last_seen: string | null; sources: number };
  categories: { category: string; n: number }[];
  stages: { stage: string; n: number }[];
  sources: { source_name: string; n: number; latest: string | null }[];
  activity: { month: string; n: number }[];
}

type ListRow = Omit<CompanyListItem, "latest"> & { l_id: string | null; l_headline: string | null; l_url: string | null; l_source: string | null; l_pub: string | null; l_event: string | null; l_cat: string | null };

/** Every organisation with activity counts and its latest development. Watchlist and most active first. */
export async function listCompanies(db: Db, userId: string, limit = 500): Promise<CompanyListItem[]> {
  const rows = (await db.query<ListRow>(
    `select o.id, o.name, o.slug, o.org_type, o.website, o.logo_url, o.strategic_importance, o.on_watchlist, o.discovered,
            exists(select 1 from user_interests ui where ui.user_id = $1 and ui.kind = 'organisation' and ui.value = o.name and ui.origin = 'explicit') as following,
            c.total as signals_total, c.recent as signals_90d,
            l.id as l_id, l.headline as l_headline, l.source_url as l_url, l.source_name as l_source, l.publication_date as l_pub, l.event_date as l_event, l.category as l_cat,
            coalesce((select array_agg(th order by n desc, th) from (
               select th, count(*) as n from market_signals s2 cross join lateral unnest(s2.themes) th
                where s2.organisations @> array[o.name] group by th order by n desc, th limit 3) z), '{}') as themes,
            coalesce((select array_agg(st order by n desc, st) from (
               select st, count(*) as n from market_signals s3 cross join lateral unnest(s3.value_chain_stages) st
                where s3.organisations @> array[o.name] group by st order by n desc, st limit 3) z), '{}') as stages
       from organisations o
       left join lateral (
         select count(*)::int as total, (count(*) filter (where coalesce(s.event_date, s.publication_date, s.discovered_at) > now() - interval '90 days'))::int as recent
           from market_signals s where s.organisations @> array[o.name]) c on true
       left join lateral (
         select s.id, coalesce(s.curated_headline, s.original_headline) as headline, s.source_url, s.source_name, s.publication_date, s.event_date, s.category
           from market_signals s where s.organisations @> array[o.name]
          order by coalesce(s.event_date, s.publication_date, s.discovered_at) desc limit 1) l on true
      order by o.on_watchlist desc, c.recent desc, o.strategic_importance desc, o.name
      limit $2`,
    [userId, limit],
  )).rows;
  return plain(rows).map(({ l_id, l_headline, l_url, l_source, l_pub, l_event, l_cat, ...o }) => ({
    ...safeLinks(o),
    latest: l_id ? safeLinks({ id: l_id, headline: l_headline ?? "", source_url: l_url ?? "", source_name: l_source ?? "", publication_date: l_pub, event_date: l_event, category: l_cat ?? "" }) : null,
  }));
}

/** One organisation's full profile, by slug. Returns null when the slug is unknown. */
export async function getCompanyProfile(db: Db, userId: string, slug: string, now = new Date()): Promise<CompanyProfile | null> {
  if (!/^[a-z0-9-]{1,120}$/.test(slug)) return null;
  const org = (await db.query<{ id: string; on_watchlist: boolean; discovered: boolean; discovered_at: string | Date | null }>(
    "select id, on_watchlist, discovered, discovered_at from organisations where slug = $1",
    [slug],
  )).rows[0];
  if (!org) return null;
  const intel = await getCompanyIntel(db, userId, org.id);
  if (!intel) return null;
  const name = intel.organisation.name;
  const since = new Date(now.getTime() - 90 * 86_400_000).toISOString();
  const yearAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1)).toISOString();

  const [stats, categories, stages, sources, activity] = await Promise.all([
    db.query<{ signals_total: number; signals_90d: number; first_seen: string | Date | null; last_seen: string | Date | null; sources: number }>(
      `select count(*)::int as signals_total,
              (count(*) filter (where coalesce(event_date, publication_date, discovered_at) > $2))::int as signals_90d,
              min(coalesce(event_date, publication_date, discovered_at)) as first_seen,
              max(coalesce(event_date, publication_date, discovered_at)) as last_seen,
              count(distinct source_name)::int as sources
         from market_signals where organisations @> array[$1]`,
      [name, since],
    ),
    db.query<{ category: string; n: number }>(
      "select category, count(*)::int as n from market_signals where organisations @> array[$1] group by category order by n desc, category",
      [name],
    ),
    db.query<{ stage: string; n: number }>(
      `select st as stage, count(*)::int as n from market_signals s cross join lateral unnest(s.value_chain_stages) st
        where s.organisations @> array[$1] group by st order by n desc, st`,
      [name],
    ),
    db.query<{ source_name: string; n: number; latest: string | Date | null }>(
      `select source_name, count(*)::int as n, max(coalesce(event_date, publication_date, discovered_at)) as latest
         from market_signals where organisations @> array[$1] group by source_name order by n desc, source_name limit 15`,
      [name],
    ),
    db.query<{ month: string; n: number }>(
      `select to_char(date_trunc('month', coalesce(event_date, publication_date, discovered_at)), 'YYYY-MM') as month, count(*)::int as n
         from market_signals where organisations @> array[$1] and coalesce(event_date, publication_date, discovered_at) >= $2
        group by 1 order by 1`,
      [name, yearAgo],
    ),
  ]);

  // Fill the last 12 months so quiet months show as zero rather than disappearing.
  const byMonth = new Map(activity.rows.map((r) => [r.month, r.n]));
  const months: { month: string; n: number }[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = d.toISOString().slice(0, 7);
    months.push({ month: key, n: byMonth.get(key) ?? 0 });
  }

  return {
    ...intel,
    organisation: { ...intel.organisation, on_watchlist: org.on_watchlist, discovered: org.discovered, discovered_at: org.discovered_at ? new Date(org.discovered_at).toISOString() : null },
    stats: plain(stats.rows[0]) as CompanyProfile["stats"],
    categories: categories.rows,
    stages: stages.rows,
    sources: plain(sources.rows) as CompanyProfile["sources"],
    activity: months,
  };
}
