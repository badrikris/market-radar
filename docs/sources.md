# Source management

Sources are where Market Radar collects material. Administrators manage them in **Settings → Sources & RSS feeds** (administrators). All sources are shared by all users. A user can hide a source from their own feed (block) without changing it for others.

## Source types

| Kind | How it is collected |
| --- | --- |
| `rss` | RSS or Atom feed. Collected every run with conditional GET (`ETag`, `Last-Modified`). This is the main and cheapest method. |
| `search` / `web` | Results from the configured search API (Tavily or Brave) for watchlist organisations. Discovered hosts are stored as `web` sources. |
| `api` | Reserved for official APIs (for example Crossref). Add only where the API terms permit this use. |

Only active `rss` sources are polled. Search runs only if a search provider and key are configured, and only within `maxSearchCallsPerRun`.

## Categories

`primary` (organisations' own newsrooms and blogs), `publishing` (industry news), `technology`, `startup`, `community`, `regulatory`, `research`.

## Reliability levels

Reliability affects evidence strength, ranking (reliability component) and how a signal is labelled.

| Level | Use for | Ranking value |
| --- | --- | --- |
| `high` | Established news organisations, official sources, recognised industry bodies (for example Retraction Watch, Crossref, STM, Nature, Science, Reuters). | 1.0 |
| `medium` | Company blogs and press releases, trade media. Company announcements are reliable about what the company says, not about market impact. | 0.65 |
| `low` | Aggregators, launch sites, sources with no editorial process. | 0.35 |
| `community` | Forums and social sites (Reddit, Hacker News, Stack Exchange). | 0.25 |

**Community sources are anecdotal.** They can show early user sentiment or problems, but they do not support a factual claim alone. A signal from a community source cannot reach evidence level 3 without independent corroboration from credible sources.

Evidence strength for a signal: base 3 (high), 2 (medium) or 1 (low or community), plus one for each additional independent host, up to two. Syndicated copies count once.

## Adding a source

1. Find the official feed URL on the site (look for "RSS", `/feed/`, `/rss.xml`, or the `<link rel="alternate" type="application/rss+xml">` element).
2. **Settings → Sources & RSS feeds** → Add. Enter name, feed URL, homepage, category and reliability.
3. Run a manual run, or wait for the next scheduled run.
4. Check the source row: `last_success_at` should be set and `last_error` empty.

The URL must be public `http` or `https`. Private network addresses, internal host names and non-standard ports are rejected by the SSRF check.

## Discovered sources

When the Scout finds a new host at least twice in one run's search results, it adds the host as a `web` source with `discovered = true` and `active = false`. It is never collected until an administrator reviews it.

To review:

1. **Settings → Sources & RSS feeds** (discovered sources are listed first, awaiting approval). Discovered organisations appear in **Settings → Organisation watchlist**.
2. Open the homepage. Decide if the source is relevant and credible.
3. If it has a feed, edit the URL to the feed, set kind `rss`, category and reliability, and activate it.
4. If not useful, leave it inactive. It will not be proposed again (the URL is unique).

New organisations found in coverage are handled the same way: they appear as discovered organisations for review.

## Failing sources

The Scout records `last_error` and `consecutive_failures` for each source. A failure never stops the run.

- **404 / 410:** the feed moved. Find the new URL on the site.
- **403 / 429:** the site blocks automated requests or rate-limits. Do not try to bypass this. Deactivate the source, or contact the publisher.
- **Parse error:** the URL returns HTML, not a feed. Find the correct feed URL.
- **Timeout:** retry later; deactivate if it continues.

The seeded source list was prepared without live network access. Verify every source after the first run and correct or deactivate failing ones.

## Rules for collection

- **Never circumvent paywalls, logins, robots directives or other access controls.** Use only content that the publisher makes publicly available through feeds or public pages.
- **Identify the collector.** Set `FETCH_USER_AGENT` with a contact URL.
- **Be polite.** The fetcher waits `perHostDelayMs` (default 1 s) between requests to one host, uses conditional requests, and caches pages for 3 days.
- **Respect page directives.** Pages marked `noindex` or `noarchive` are not stored as body text; only feed text and metadata are used.
- **Link, do not republish.** Signals store a factual summary and link to the original. Users read the full article at the source.
- **Images.** Thumbnails come from the publisher's own metadata (`og:image`, feed media) with attribution. If no suitable image exists, a neutral category fallback is used.

## LinkedIn

LinkedIn is not collected. LinkedIn does not offer an API that permits this kind of monitoring, and its terms prohibit scraping. Use LinkedIn only through permitted methods, for example:

- A user reads a post and adds its link as evidence to an opportunity.
- An organisation's official newsroom or blog that also publishes the announcement is added as a source.

Any LinkedIn host found by search is treated as a `community` source and is not activated automatically.

## Watchlists

**Settings → Technologies & keywords** controls what the Scout searches for and how items are classified:

- **Organisations:** name, aliases, type, strategic importance (1–5), on watchlist. Aliases improve matching (for example "Atypon" for Wiley).
- **Technologies** and **keywords:** added to the deterministic relevance filter.
- **Themes:** from the taxonomy in `src/lib/config/taxonomy.ts`.

Each watchlist organisation uses `queriesPerOrganisation` search calls per run (default 1), within `maxSearchCallsPerRun`.
