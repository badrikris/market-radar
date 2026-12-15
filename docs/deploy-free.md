# Free hosting: Vercel + Supabase + GitHub Actions

This setup costs nothing to host. You pay only for AI and search usage (Anthropic, Tavily).

| Part | Service (free plan) | What it does |
| --- | --- | --- |
| Web app | Vercel Hobby | Serves the site and API. Functions stop after 300 seconds. |
| Database | Supabase Free | Postgres with pgvector, 500 MB. |
| Pipeline runs | GitHub Actions | Runs `npm run pipeline:run` (up to 2 hours per run). Private repositories get 2,000 free minutes a month. |

A full pipeline run usually takes longer than 300 seconds, so it cannot run inside a Vercel function on the free plan. With `PIPELINE_RUNNER=github`, the **Run now** button starts the `Pipeline run` workflow (`.github/workflows/pipeline.yml`) instead. The workflow writes to the same database, so the briefing appears on the site when it finishes.

Limits to know:

- **Vercel Hobby is for personal, non-commercial use.** For a company tool, Vercel Pro (about USD 20 a month) is the compliant option. Pro also allows 800-second functions; you can then keep `PIPELINE_RUNNER=github` or switch back to `inline`.
- **Supabase pauses a free project after 7 days without database activity.** Scheduled runs keep it active. A paused project is restored from the Supabase dashboard.
- GitHub runners and Vercel use IPv4. Supabase's direct connection (`db.<ref>.supabase.co`) is IPv6 only, so use the **pooler** connection strings below.

## 1. Supabase (database)

1. Sign up at [supabase.com](https://supabase.com) and create a project. Pick the region closest to your users (for example Mumbai). Save the database password in a password manager.
2. Open **Connect** (top of the project page). Copy two connection strings and put your password in each:
   - **Transaction pooler** (port 6543): for Vercel.
   - **Session pooler** (port 5432): for GitHub Actions.

The app creates the `vector` extension, tables and row-level security on first start. Nothing else is needed in Supabase.

## 2. GitHub (pipeline runs)

1. Merge the application code into `main`. The workflow must be on the default branch before it can be started.
2. Repository **Settings → Secrets and variables → Actions → New repository secret**. Add:
   - `DATABASE_URL`: the Supabase **session pooler** string.
   - `ANTHROPIC_API_KEY`
   - `TAVILY_API_KEY`
   - Optional, only if you use them: `OPENAI_API_KEY`, `VOYAGE_API_KEY`, `BRAVE_SEARCH_API_KEY`, `AI_PRICE_OVERRIDES`, `FETCH_USER_AGENT`, and for Telegram highlights `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `APP_BASE_URL`.
3. Create a token that lets the web app start the workflow: your profile **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
   - Repository access: **Only select repositories** → this repository.
   - Permissions: **Actions: Read and write** (Metadata: Read is added automatically). Nothing else.
   - Copy the token. You enter it in Vercel in the next step. Set a reminder to replace it before it expires.

## 3. Vercel (web app)

1. Sign up at [vercel.com](https://vercel.com) with your GitHub account. **Add New → Project** → import this repository. Vercel detects Next.js; keep the build settings.
2. Before the first deploy, open **Environment Variables** and add:

   | Name | Value |
   | --- | --- |
   | `DATABASE_URL` | Supabase **transaction pooler** string |
   | `DATABASE_POOL_MAX` | `3` |
   | `ANTHROPIC_API_KEY` | your key |
   | `TAVILY_API_KEY` | your key |
   | `ALLOWED_EMAIL_DOMAINS` | `tnqtech.com` |
   | `ADMIN_EMAILS` | your own work email |
   | `REGISTRATION_OPEN` | `true` |
   | `PIPELINE_RUNNER` | `github` |
   | `GITHUB_DISPATCH_TOKEN` | the fine-grained token from step 2.3 |
   | `GITHUB_REPOSITORY` | `owner/name` of this repository |
   | `SCHEDULER_MODE` | `cron` |
   | `RESEND_API_KEY` | optional: Resend key, for **Forgot password** emails |
   | `EMAIL_FROM` | optional: sender on a domain verified in Resend, e.g. `Market Radar <radar@yourdomain.com>` |

3. **Deploy.** The first request applies the database migrations and seeds the default sources and watchlists.
4. Open the site, register with your admin email, and press **Run now**. The run appears under **Actions → Pipeline run** on GitHub within a minute and in the header status once it starts.

## Checks

- **Settings → AI** and **Settings → Search** show which keys the server sees (presence only, never values).
- A failed workflow shows its log under **Actions → Pipeline run**. A failed or partial run also appears in **Operations → Runs**.
- "Run now is set to use GitHub Actions, but … is not set": add the named variable in Vercel and redeploy.
- "Could not start the run on GitHub Actions": the token is wrong, expired, lacks **Actions: Read and write**, or the workflow is not on `main`.

Automatic runs (twice a day) are configured separately; see [Scheduling](../README.md#scheduling).
