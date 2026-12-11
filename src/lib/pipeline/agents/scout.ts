import { canonicaliseUrl, hostOf } from "@/lib/ingest/url";
import { parseFeed } from "@/lib/ingest/rss";
import type { RawItem, RunContext } from "../context";

interface SourceRow {
  id: string;
  name: string;
  kind: string;
  url: string;
  category: string;
  reliability: string;
  etag: string | null;
  last_modified: string | null;
  consecutive_failures: number;
}

const KNOWN_RELIABILITY: Record<string, string> = {
  "scholarlykitchen.sspnet.org": "high", "retractionwatch.com": "high", "crossref.org": "high", "stm-assoc.org": "high",
  "nature.com": "high", "science.org": "high", "reuters.com": "high", "ft.com": "high", "techcrunch.com": "medium",
  "researchinformation.info": "medium", "reddit.com": "community", "news.ycombinator.com": "community", "linkedin.com": "community",
};

export function reliabilityForHost(host: string): string {
  for (const [h, r] of Object.entries(KNOWN_RELIABILITY)) if (host === h || host.endsWith(`.${h}`)) return r;
  return "medium";
}

/**
 * Agent 1 — Market Scout. Low-cost collection first (RSS/official feeds), then selective web search
 * for watchlist organisations. A failing source never fails the run.
 */
export async function runScout(ctx: RunContext): Promise<RawItem[]> {
  const { db, settings } = ctx;
  const maxDocs = settings.limits.maxDocumentsPerRun;
  const sources = (await db.query<SourceRow>("select id, name, kind, url, category, reliability, etag, last_modified, consecutive_failures from sources where active and kind = 'rss' order by consecutive_failures asc, name")).rows;
  const known = new Set((await db.query<{ canonical_url: string }>("select canonical_url from articles where discovered_at > now() - interval '120 days'")).rows.map((r) => r.canonical_url));
  const items: RawItem[] = [];
  const seen = new Set<string>();

  const add = (it: RawItem) => {
    const c = canonicaliseUrl(it.url);
    ctx.stats.articlesSeen++;
    if (seen.has(c)) return;
    seen.add(c);
    if (known.has(c)) {
      ctx.stats.duplicateArticles++;
      return;
    }
    if (it.publishedAt && it.publishedAt < ctx.lookbackFrom) return;
    if (items.length < maxDocs) items.push(it);
  };

  await ctx.step("scout", "rss_collection", async () => {
    for (const [n, s] of sources.entries()) {
      if (!ctx.timeLeft()) break;
      ctx.progress("scout", `RSS feeds: ${s.name}`, n, sources.length);
      // Incremental collection: conditional GET unless this is the historical scan.
      const res = await ctx.fetch(s.url, {
        timeoutMs: settings.limits.fetchTimeoutMs,
        accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5",
        etag: ctx.kind === "initial" ? null : s.etag,
        lastModified: ctx.kind === "initial" ? null : s.last_modified,
      });
      if (!res.ok) {
        ctx.stats.sourcesFailed++;
        await db.query("update sources set last_fetched_at = now(), last_error = $2, consecutive_failures = consecutive_failures + 1 where id = $1", [s.id, res.error ?? `HTTP ${res.status}`]);
        await ctx.error("scout", `Source failed: ${s.name}`, res.error, s.id);
        continue;
      }
      ctx.stats.sourcesAccessed++;
      await db.query("update sources set last_fetched_at = now(), last_success_at = now(), last_error = null, consecutive_failures = 0, etag = $2, last_modified = $3 where id = $1", [s.id, res.etag, res.lastModified]);
      if (res.notModified) continue;
      try {
        const feed = parseFeed(res.body);
        for (const f of feed.items) {
          if (!f.link || !f.title) continue;
          add({
            sourceId: s.id, sourceName: s.name, sourceCategory: s.category, reliability: s.reliability, url: f.link, title: f.title,
            description: f.description, content: f.contentText, publishedAt: f.publishedAt, author: f.author,
            images: f.images.map((i) => ({ url: i.url, width: i.width, height: i.height, method: i.method })), via: "rss",
          });
        }
      } catch (e) {
        ctx.stats.sourcesFailed++;
        await db.query("update sources set last_error = $2 where id = $1", [s.id, `Parse error: ${(e as Error).message}`]);
        await ctx.error("scout", `Feed parse failed: ${s.name}`, (e as Error).message, s.id);
      }
    }
    return { sources: sources.length, items: items.length };
  });

  if (ctx.search && settings.search.queriesPerOrganisation > 0) {
    await ctx.step("scout", "watchlist_search", async () => {
      const orgs = (await db.query<{ name: string }>("select name from organisations where on_watchlist order by strategic_importance desc, name")).rows;
      const days = Math.max(1, Math.ceil((ctx.now.getTime() - ctx.lookbackFrom.getTime()) / 86_400_000));
      const sourceHosts = new Set((await db.query<{ url: string; homepage: string | null }>("select url, homepage from sources")).rows.flatMap((r) => [hostOf(r.url), hostOf(r.homepage ?? "")]));
      const discoveredHosts = new Map<string, number>();
      for (const [n, o] of orgs.entries()) {
        if (ctx.stats.searchCalls >= settings.limits.maxSearchCallsPerRun || !ctx.timeLeft()) break;
        ctx.progress("scout", `Web search: ${o.name}`, n, Math.min(orgs.length, settings.limits.maxSearchCallsPerRun));
        ctx.stats.searchCalls++;
        try {
          const results = await ctx.search!.search(`"${o.name}" (announces OR launches OR acquires OR partnership OR AI OR publishing)`, { days, maxResults: 6 });
          for (const r of results) {
            const host = hostOf(r.url);
            if (!sourceHosts.has(host)) discoveredHosts.set(host, (discoveredHosts.get(host) ?? 0) + 1);
            add({
              sourceId: null, sourceName: r.source ?? host, sourceCategory: "publishing", reliability: reliabilityForHost(host), url: r.url,
              title: r.title, description: r.snippet, content: "", publishedAt: r.publishedAt, author: null, images: [], via: "search",
            });
          }
        } catch (e) {
          await ctx.error("scout", `Search failed for ${o.name}`, (e as Error).message);
        }
      }
      // Source discovery: hosts that repeatedly surface relevant news are proposed (inactive) for admin review.
      for (const [host, n] of discoveredHosts) {
        if (n < 2) continue;
        const r = await db.query(
          `insert into sources(name, kind, url, homepage, category, reliability, active, discovered) values ($1, 'web', $2, $2, 'publishing', $3, false, true) on conflict (url) do nothing returning id`,
          [host, `https://${host}/`, reliabilityForHost(host)],
        );
        if (r.rows.length) ctx.stats.sourcesDiscovered++;
      }
      return { searchCalls: ctx.stats.searchCalls };
    });
  } else {
    ctx.stats.stagesSkipped.push("web_search (no search provider configured)");
  }
  return items;
}
