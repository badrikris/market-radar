# Market Radar

Market Radar is an internal market-intelligence and opportunity-discovery application for product managers at TNQ Tech. It monitors scholarly publishing, research infrastructure, publishing technology and adjacent industries. It turns verified developments into signals, insights and opportunity hypotheses that a product manager can investigate.

The main page is:

- **Market Feed** (`/feed`): a personalised, explainable stream of market signals. Each card shows the facts, the original source and, on request, the AI interpretation.

## Principles

- **Evidence before interpretation.** Facts and AI interpretation are stored and shown separately. AI text is labelled "AI interpretation".
- **Every claim links to its source.** Links open the original article in a new tab. The application does not render external HTML.
- **No fabricated intelligence.** If a credential is missing, the application shows a "configuration required" state. It never shows sample or demo market data.
- **Explicit evidence levels.** 1 Hypothesis, 2 Emerging signal, 3 Supported insight, 4 Validated opportunity. Only an administrator or authorised person can set level 4 or the status "validated".
- **Customer problems, not features.** Opportunities state the customer problem, the job to be done, the riskiest assumptions and small experiments to test them.
- **Independent judgement first.** "Think further" prompts come before "Reveal AI interpretation".
- **Information value over engagement.** The feed ranks for relevance and novelty, removes redundant coverage, and keeps a configured share of strategic, adjacent and exploratory items.
- **Respect for sources.** The collector identifies itself, rate-limits per host, honours page-level `noindex`/`noarchive` directives, does not bypass paywalls or authentication, and does not collect LinkedIn.

See [docs/product-principles.md](docs/product-principles.md) for the product-management background.

## Features

- Agent pipeline: Scout, Researcher, Historian, Curator, Analyst, Opportunity Explorer and Critic, then the Evaluator (quality audit) and the briefing. See [docs/architecture.md](docs/architecture.md).
- Cost ladder: RSS and official feeds first, deterministic filtering before any AI call, small models for classification, large models only for synthesis. Per-run token and cost budgets.
- Event-level deduplication: syndicated copies and repeated coverage attach to one event. A signal resurfaces only when a material update occurs.
- Explainable recommendations: each card states why it is shown ("Because you follow Wiley", "Innovation from an adjacent industry").
- Reading state per user: open, read, archive, dismiss, save, undo, restore, "catch me up".
- Watchlists for organisations, technologies and keywords. Source management with reliability levels and admin approval of discovered sources.
- Operations drawer for administrators: run history, steps, errors, cost estimates, manual runs.
- Light and dark themes. Desktop-first, responsive.

## Quick start (development)

Requirements: Node.js 20 or later.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000 and register. Without `DATABASE_URL`, the application uses an embedded PGlite database in `.data/pglite`. It needs no database server. Migrations run automatically on first connection.

The first account becomes the administrator, unless `ADMIN_EMAILS` is set. In that case only the listed emails become administrators. `ALLOWED_EMAIL_DOMAINS` limits registration to organisation domains.

Without API keys the feed still collects RSS sources and classifies them deterministically. AI interpretation, deep research and synthesis show "configuration required". Add `ANTHROPIC_API_KEY` (or `OPENAI_API_KEY`) to `.env.local` to enable them.

Run the pipeline once from the command line:

```bash
npm run pipeline:run
```

The embedded PGlite database supports one process at a time. Stop `npm run dev` before you run a CLI script against the same `PGLITE_DIR`, or use Postgres.

## Production setup

For a free setup on Vercel, Supabase and GitHub Actions, follow [docs/deploy-free.md](docs/deploy-free.md).

1. Create a Postgres 15+ database with pgvector. On Supabase: **Database → Extensions → enable `vector`** (the first migration also runs `create extension if not exists vector`).
2. Set `DATABASE_URL` to the server-side connection string. On serverless hosts use the Supabase pooler and a small `DATABASE_POOL_MAX` (2–5).
3. Set the other environment variables from [.env.example](.env.example). Keep secrets in the host's environment settings only.
4. Apply migrations and seed the organisation watchlist, sources and default settings:

   ```bash
   npm run db:migrate
   npm run db:seed
   ```

5. Build and start: `npm run build && npm start`.
6. Sign in as administrator and press **Run now** to build the first briefing. Automatic runs are optional (see Scheduling).
7. Sign in as administrator. Check **Operations → Source health** after the first run (see Known limitations).

On Supabase, migration `0002_supabase_rls.sql` enables row-level security and revokes access for the `anon` and `authenticated` roles. The application connects only from the server; the Supabase REST API exposes no data.

### Docker

```bash
cp .env.example .env    # add API keys
docker compose up --build -d
docker compose run --rm web npm run db:seed
```

The stack has three services: `db` (pgvector/pgvector:pg16), `web` (`npm start`, applies migrations at start) and `worker` (`npm run worker`). Change the database password in `docker-compose.yml` before you expose the stack.

## Scheduling

**Runs are button-triggered by default.** An administrator presses **Run now** in the header (or in Operations → Run history) and picks which pieces to run: the market feed, the STM value chain, market sizing sources. Each piece can run on its own, so one can be tested without re-running the feed. The market feed starts switched off, and the choice is remembered in the browser. `npm run pipeline:run -- --pieces value_chain` does the same from the command line. The run executes inside the web server, so no worker, cron or secret is needed.

Automatic runs are off by default. To turn them on, enable the schedule in **Settings → Agent schedule** (suggested times: 07:00 and 18:00 Asia/Kolkata, every day) and pick one of the trigger options below. The first run is a **historical scan of the previous 30 days** (`initialLookbackDays`). Later runs are incremental from the end of the previous successful window.

Every trigger calls the same scheduler tick. The tick runs only a slot that is due (scheduled time has passed, within the grace window of 6 hours). Slot keys (for example `2026-12-11:morning`) and a database lease lock make the tick idempotent: many callers cannot start duplicate runs.

| Option | When to use | Configuration |
| --- | --- | --- |
| A. Worker process | Docker, VMs, Render, Railway, Fly.io | `SCHEDULER_MODE=worker`; run `npm run worker` as a second process. The worker ticks every minute (`SCHEDULER_INTERVAL_MS`). It applies migrations and seeds defaults on first start. |
| B. Vercel Cron | Vercel | `SCHEDULER_MODE=cron`; set `CRON_SECRET` and add `"crons": [{ "path": "/api/cron", "schedule": "*/15 * * * *" }]` to `vercel.json`. Vercel sends `Authorization: Bearer <CRON_SECRET>` automatically. Needs Vercel Pro: Hobby allows only one cron call a day (±59 minutes) and stops functions after 300 seconds, which is shorter than a run. On Hobby, use option E. |
| C. Supabase pg_cron | Any host where you prefer the database to trigger runs | `SCHEDULER_MODE=cron`; schedule `pg_net` to call `/api/cron` every 15 minutes with the bearer token. Example below. |
| D. Embedded | One long-running Node server | `SCHEDULER_MODE=embedded`; the scheduler loop starts inside the Next.js server (`src/instrumentation.ts`). Do not use with several instances or on serverless. |
| E. GitHub Actions (free) | Vercel Hobby, or any host without a long-running process | `.github/workflows/scheduled-runs.yml` runs `npm run scheduler:tick` on a GitHub runner at 07:00 and 18:00 IST, with a catch-up tick 45 minutes after each. The run happens on the runner (up to 6 hours), not in a web function. Set `SCHEDULER_MODE=cron` on the web host and add the repository secrets listed below. |

### GitHub Actions setup (option E)

1. In the GitHub repository, open **Settings → Secrets and variables → Actions** and add these repository secrets:
   - `DATABASE_URL`: the Supabase **Session pooler** connection string (Project → Connect). GitHub runners have no IPv6, so the direct `db.<ref>.supabase.co` host does not work.
   - `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`, matching the provider in **Settings → AI**.
   - Optional, only if you use them in the app: `TAVILY_API_KEY`, `BRAVE_SEARCH_API_KEY`, `VOYAGE_API_KEY`, `OPENAI_BASE_URL`, `AI_PRICE_OVERRIDES`, `FETCH_USER_AGENT`, and for Telegram highlights `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `APP_BASE_URL`.
2. In the app, turn on **Settings → Agent schedule** (07:00 and 18:00, Asia/Kolkata).
3. On the **Actions** tab, open **Scheduled runs** and press **Run workflow** once to check the setup. The log ends with the tick result, for example `{"status":"idle","reason":"no slot due"}` outside the run times.

The workflow file holds the times in UTC (`30 1 * * *` is 07:00 IST, `30 12 * * *` is 18:00 IST). If you change the times in Settings, change the cron lines too. GitHub may start a scheduled workflow late when it is busy; the catch-up tick and the 6-hour grace window cover that. GitHub pauses scheduled workflows in a public repository after 60 days without commits and emails the owner; re-enable it from the Actions tab.

Supabase pg_cron example (enable the `pg_cron` and `pg_net` extensions first; store the secret in Supabase Vault in production):

```sql
select cron.schedule(
  'market-radar-tick',
  '*/15 * * * *',
  $$
  select net.http_get(
    url := 'https://radar.example.com/api/cron',
    headers := jsonb_build_object('Authorization', 'Bearer ' || '<CRON_SECRET>'),
    timeout_milliseconds := 5000
  );
  $$
);
```

`/api/cron` accepts GET and POST. Without the correct bearer token it returns HTTP 401. If `CRON_SECRET` is not set it returns HTTP 503.

## AI provider configuration

Administrators select the provider and models in **Settings → AI provider**. API keys come only from environment variables.

| Task | Default model (Anthropic) |
| --- | --- |
| Classification | `claude-haiku-5-5` |
| Summarisation | `claude-haiku-5-5` |
| Deep research | `claude-sonnet-5-5` |
| Synthesis (Analyst, Opportunity Explorer, Critic) | `claude-opus-5-5` |

- **Anthropic** (default): set `ANTHROPIC_API_KEY`.
- **OpenAI** or an OpenAI-compatible gateway: set `OPENAI_API_KEY` and, if needed, `OPENAI_BASE_URL`. Select "OpenAI" and enter model names in Settings.
- Per-run limits (`maxTokensPerRun`, `maxCostUsdPerRun`, `maxDeepResearchPerRun`, `maxSearchCallsPerRun`) are in **Settings → Cost & limits**. Cost figures are estimates from list prices; override prices with `AI_PRICE_OVERRIDES`.

### Embeddings

- **Local lexical** (default): hashed word and bigram vectors. Free and offline. Good for near-duplicate detection, not semantic.
- **OpenAI** `text-embedding-3-small` at 1024 dimensions (uses `OPENAI_API_KEY`).
- **Voyage** (uses `VOYAGE_API_KEY`).

All vectors have 1024 dimensions. If you change the embedding provider, existing vectors stay in the old space until the items are reprocessed; similarity across the two spaces is not meaningful.

### Web search

Select **Tavily** (`TAVILY_API_KEY`) or **Brave Search** (`BRAVE_SEARCH_API_KEY`) in Settings. The Scout uses search only for watchlist organisations, within `maxSearchCallsPerRun`. Hosts that appear repeatedly in results are proposed as discovered sources, inactive until an administrator approves them.

### Telegram highlights

After each run (Run now or scheduled), the top 5–10 signals of the new briefing can be sent to one Telegram chat: headline, why it matters (labelled when it is AI interpretation) and a link to the source. Only stored, source-linked signals are sent; a quiet run sends nothing unless you turn on the "no new developments" note. Delivery failures are recorded as a `notifier` step and never change the run's status.

1. In Telegram, open **@BotFather**, send `/newbot`, and follow the prompts. BotFather replies with a token.
2. Open your new bot and send it any message (for example `/start`). A bot cannot message you first.
3. Find your chat id: open `https://api.telegram.org/bot<token>/getUpdates` in a browser and read `result[0].message.chat.id` (a number; group ids start with `-`).
4. Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` wherever runs execute: the web app's environment (Vercel or `.env.local`) for Run now and **Send test message**, and the GitHub Actions repository secrets when runs go through GitHub Actions. Optionally set `APP_BASE_URL` to add an "Open Market Radar" link. Restart or redeploy after changing them.
5. In **Settings → Telegram highlights**, press **Send test message**. Change the number of highlights or turn delivery off there.

## Sources

Seeded sources are RSS feeds from publishers, industry blogs, research infrastructure, technology companies and community sites. Administrators manage them in **Settings → Sources & RSS feeds**: add, deactivate, change reliability, approve discovered sources. See [docs/sources.md](docs/sources.md).

## Which services require external credentials

| Service | Variable(s) | Without it |
| --- | --- | --- |
| AI provider (Anthropic or OpenAI) | `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` | The feed still works from RSS with deterministic classification and scoring. Materiality checks use heuristics. AI interpretation, deep research, insights, themes commentary, opportunities and the Critic do not run. The briefing has status "AI not configured". Pages show "configuration required". No intelligence is fabricated. |
| Web search API | `TAVILY_API_KEY` or `BRAVE_SEARCH_API_KEY` | Collection uses RSS sources only. No watchlist searches and no source discovery. The run records "web_search skipped". |
| Postgres with pgvector (Supabase or other) | `DATABASE_URL` | Embedded PGlite is used. Suitable for development and a single process only. Not suitable for serverless or multi-instance hosting. |
| Semantic embeddings (optional) | `OPENAI_API_KEY` or `VOYAGE_API_KEY` | Local lexical embeddings are used. Deduplication and similarity use stricter thresholds; semantic search quality is lower. |
| Scheduler secret (only for automatic runs via cron) | `CRON_SECRET` | `/api/cron` rejects all calls. Not needed for Run now. |
| Telegram highlights (optional) | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | No Telegram messages. Settings → Telegram highlights shows "not configured" with the missing names. |

The header shows the configuration state to all users without revealing any secret.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm test` | Unit and integration tests (Vitest, in-memory PGlite, no network) |
| `npm run typecheck` | TypeScript check |
| `npm run db:migrate` | Apply SQL migrations in `db/migrations` |
| `npm run db:seed` | Seed organisations, sources, watchlists and default settings (idempotent) |
| `npm run worker` | Long-running scheduler worker |
| `npm run pipeline:run` | Run the pipeline once now (manual slot) |
| `npm run user:create -- --email a@example.com --name "A Person" [--admin]` | Create a user from the command line (works when registration is closed; password from `MR_PASSWORD` or stdin) |
| `npm run user:reset-password -- --email a@example.com` | Set a new password for an existing account and sign it out everywhere (password from a hidden prompt, `MR_PASSWORD` or stdin) |
| `npm run eval --` | Run the Evaluator against stored outputs (findings appear in **Operations → Evaluations**) |

## Tests

```bash
npm test
```

Tests use an in-memory PGlite database, fake fetch responses with RSS fixtures, and a fake AI provider. They need no network and no API keys.

## Known limitations

- **LinkedIn is not collected.** There is no permitted API for this use. Add LinkedIn content only through a permitted method (for example, a person pastes a link as evidence).
- **Paywalled content is not retrieved.** The application uses the feed text and page metadata that is publicly available. It does not bypass paywalls or logins.
- **Feeds change.** Publishers move or remove RSS feeds. Failed sources show their last error and failure count in **Operations → Source health**.
- **Source URLs need verification.** This repository was built and tested without live network access to the RSS sources. After the first run, check **Operations → Source health** and correct or deactivate sources that fail.
- **Local lexical embeddings are not semantic.** Configure OpenAI or Voyage embeddings for semantic similarity and search.
- **Costs are estimates.** They use list prices per million tokens and the token counts the provider reports. Check the provider's billing for actual cost.
- **No email delivery.** Notification preferences are stored, but no email sender is configured.
- **Run now on serverless hosting** is limited by the platform's function duration (Vercel Hobby: 300 seconds). Set `PIPELINE_RUNNER=github` so Run now starts the run on GitHub Actions instead (see [docs/deploy-free.md](docs/deploy-free.md)), or run `npm run pipeline:run` from a machine.
- **robots.txt is honoured for every fetch** (feeds, article pages and metadata). Rules for the `MarketRadarBot` token win over `*`; a missing robots.txt allows fetching and a server error blocks the site for six hours. Page-level `noindex`/`noarchive` directives are also honoured (body text is not stored). `RESPECT_ROBOTS_TXT=false` exists only for testing against your own sites.
- **Embedded PGlite is single-process.** Use Postgres when the web server and worker run at the same time.

## Documentation

- [docs/architecture.md](docs/architecture.md): pipeline, data model, deduplication, recommendation engine, scheduling, security, performance.
- [docs/product-principles.md](docs/product-principles.md): product-management principles and how they shape features.
- [docs/operations.md](docs/operations.md): runbook for administrators.
- [docs/sources.md](docs/sources.md): source management.
- [CLAUDE.md](CLAUDE.md): contributor guide.
