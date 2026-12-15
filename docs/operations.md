# Operations runbook

This runbook is for administrators. Most tasks use the **Admin** drawer (header menu → Admin) or the command line on a host with the production environment variables.

## Monitoring runs

Open **Operations** from the profile menu (administrators). The **Runs** tab shows, for each run:

- Slot key (for example `2026-12-11:morning`), kind (`initial`, `morning`, `evening`, `manual`) and trigger (`schedule`, `cron`, `manual`, `cli`).
- Status, attempt number, start and finish times, last heartbeat.
- Statistics: sources accessed and failed, articles seen, processed, filtered and duplicate, new events, material updates, signals created and updated, deep-research tasks, insights, opportunities, suspected injection attempts.
- AI calls, tokens and estimated cost.
- `stagesSkipped`: stages that did not run and why (for example "web_search (no search provider configured)").
- Steps (`agent_steps`) with model, tokens and cost per AI call, and errors (`agent_errors`) with the agent and source.

The header shows the last successful update, the next scheduled run and whether a run is in progress.

### Run statuses

| Status | Meaning | Action |
| --- | --- | --- |
| `succeeded` | All stages ran without errors. | None. |
| `partial` | The run finished, but some sources, items or stages failed, the AI budget was reached, or the run timed out. Signals that were processed are saved and visible. | Read the errors. Fix the cause (source URL, key, limits). The next scheduled slot continues from this window. |
| `failed` | A fatal error stopped the run (for example the database was unreachable). | Read `error`. The scheduler retries the slot on the next tick, up to `maxAttempts` (default 3), within the grace window (default 6 hours). |
| `skipped` | Not started (slot already done, another run held the lock). | None. |
| `running` | In progress. | If the heartbeat is older than 15 minutes, the run is stale (see below). |

### Interpreting partial runs

Common causes, in order of frequency:

1. **Source failures.** A feed returned 404, 403 or a parse error. See **Operations → Source health** for `last_error` and `consecutive_failures`. One failing source does not stop the run.
2. **Article retrieval skipped.** A site blocks automated requests or requires a subscription. This is recorded as a skipped step, not an error. The signal uses the feed text.
3. **AI budget reached.** `maxTokensPerRun` or `maxCostUsdPerRun` stopped later AI steps. Items still get deterministic classification.
4. **Timeout.** `runTimeoutMinutes` was reached. `stagesSkipped` says at which item processing stopped. Items not processed are collected again in the next run because the window overlaps.
5. **AI errors.** Invalid key, rate limit, model name not available. The step error shows the provider message.

### Retrying

- A `failed` slot is retried automatically on the next scheduler tick.
- To run now: the **Run now** button in the header (administrators), or `npm run pipeline:run` on the server. Run now has a toggle per piece (market feed, STM value chain, market sizing sources); `--pieces feed,value_chain` does the same on the command line. A run without the market feed does not move the feed's look-back window. New pieces register their code in `src/lib/pipeline/piece-runners.ts`. A manual run uses its own slot and the same lock, so it cannot overlap a scheduled run.
- A slot that already succeeded or was partial is never re-run. Use a manual run to collect again.

### Stale-run recovery

A process can stop during a run (deployment, crash, serverless timeout). The run then stays `running` without heartbeats.

- The next tick for the same slot sees a heartbeat older than `min(15, runTimeoutMinutes)` minutes, marks the run `failed` with "Stale run: no heartbeat", and retries it.
- The pipeline lock is a lease of `runTimeoutMinutes + 5` minutes. It expires by itself. No manual unlock is necessary.
- To clear a lock immediately (only when you are sure no run is active):

  ```sql
  delete from app_settings where key = 'pipeline_lock';
  ```

## Schedule

Runs are started with **Run now** by default; the automatic schedule is off. **Settings → Agent schedule**: enable or disable automatic runs, time zone, run times (07:00 and 18:00 Asia/Kolkata when enabled), historical scan days (default 30), grace hours, maximum attempts, run timeout.

If you enable the schedule, check that exactly one trigger mechanism is active (`SCHEDULER_MODE`). Several triggers are safe (the tick is idempotent) but waste requests.

## Telegram highlights

Each finished run (succeeded or partial) sends its briefing's top signals to `TELEGRAM_CHAT_ID`, once per run. The outcome is an agent step `notifier / telegram` on the run: `ok` (sent), `skipped` (off, not configured, or nothing to send) or `error` (Telegram refused or was unreachable; the run's status is unchanged). To resend, use **Send latest briefing now** in Settings → Telegram highlights. Setup steps are in the README.

## Sources

See [sources.md](sources.md). Summary:

- **Add:** **Settings → Sources & RSS feeds** → Add source. Give the feed URL, homepage, category and reliability.
- **Remove:** deactivate rather than delete. Existing articles and signals keep their source name and links.
- **Discovered sources** appear inactive with the "discovered" label. Review and activate or ignore.
- Sources with many consecutive failures are listed first in the failure view. Correct the URL or deactivate.

## Cost limits

**Settings → Cost & limits**:

| Setting | Default | Effect |
| --- | --- | --- |
| `maxTokensPerRun` | 2 000 000 | AI calls stop when the next call would exceed it. A quarter of this and of the cost limit is kept for the briefing (synthesis) while items are processed. |
| `maxCostUsdPerRun` | 5 | Hard limit. A call is refused if its worst case (prompt plus full output allowance) would take the run over it, so a run never exceeds it. |
| `maxDeepResearchPerRun` | 10 | Signals verified by the Researcher per run. |
| `maxSearchCallsPerRun` | 40 | Web search requests per run. |
| `maxDocumentsPerRun` | 300 | Items collected per run. |
| `fetchTimeoutMs` | 15 000 | Per request. |
| `perHostDelayMs` | 1 000 | Minimum delay between requests to one host. |

Two runs a day at the default limits cost at most USD 10 per day in AI usage, plus web search (up to 40 calls a run, about USD 0.32 at Tavily pay-as-you-go prices). Typical runs cost much less, because most items are filtered or deduplicated before any AI call. Cost figures are estimates from list prices. Compare with the provider's billing each month and set `AI_PRICE_OVERRIDES` if prices change.

### Billing & runs view

Administrators open it from the profile menu (**Billing & runs**) or by clicking the run status in the header. It shows:

- **The current run, live.** Stage, items processed, last heartbeat, cost so far, errors, a link to the GitHub Actions run, and a log that updates every 4 seconds. The pipeline writes a heartbeat every 20 seconds, so a heartbeat older than 3 minutes means the run is probably stuck or its process stopped. After 15 minutes without a heartbeat the run is marked failed and can be started again.
- **Cost per run**, with AI calls, tokens, AI cost, search calls and search cost. Expand a run to see cost by model, by stage and by agent.
- **Today, this month and the last 30 days**, plus daily and monthly totals, against the per-run limits and the monthly budget.

Every AI call is recorded in `agent_usage` with the token counts from the provider's response (including cache tokens, and calls that failed after being billed). Every web search call is recorded with the price per call set in **Settings → Cost & limits → Billing** (Tavily USD 0.008, Brave USD 0.005 by default). Progress lines go to `agent_events`. All figures are estimates; free monthly credits are not deducted and embedding calls are not included.

The optional **monthly budget** covers AI and search together. When this month's spend reaches it, runs still collect sources but skip AI stages.

To reduce cost: use a smaller synthesis model, reduce `maxDeepResearchPerRun`, set `queriesPerOrganisation` to 0, or remove watchlist organisations with low strategic importance.

## Rotating keys and secrets

1. Create the new key with the provider (Anthropic, OpenAI, Voyage, Tavily, Brave). For Telegram, send `/revoke` to @BotFather to get a new bot token.
2. Update the environment variable on every process that uses it: web, worker, and any cron host.
3. Restart or redeploy those processes. The application reads keys at start and per run.
4. Check the header status and the next run's steps.
5. Revoke the old key.

`CRON_SECRET`: update the variable in the application and in the caller (Vercel sets the header automatically; update the pg_cron job or system cron by hand).

Database password: update it in Supabase, then update `DATABASE_URL` everywhere and restart.

To sign out all users (for example after a suspected compromise):

```sql
delete from sessions;
```

## Backups

- **Supabase:** daily backups are included on paid plans; point-in-time recovery is an add-on. Check the retention for your plan under Database → Backups. Test a restore to a separate project before you depend on it.
- **Self-hosted Postgres:** schedule `pg_dump --format=custom` and store the files off the host. The pgvector extension must exist on the restore target.
- **Embedded PGlite (development):** copy the `PGLITE_DIR` directory while the application is stopped.

The configuration (`app_settings`, `organisations`, `watchlists`, `sources`) is small. Export it before large changes:

```bash
pg_dump "$DATABASE_URL" --data-only -t app_settings -t organisations -t watchlists -t sources > config-backup.sql
```

## User requests

Users can do these themselves in **Settings → Feed & privacy**:

- **Reset recommendations.** Deletes learned behavioural weights. Keeps reading history, saved items and explicit follows.
- **Clear reading history.** Sets all signals back to unread, removes archive and dismiss state and the interaction log. Keeps saved items and explicit feedback.

An administrator can run the same actions for a user who asks (for example, from a script that calls `resetRecommendations(db, userId)` or `clearReadingHistory(db, userId)` in `src/lib/feed/service.ts`). Do this only at the user's request.

To deactivate a user, delete their sessions and set a random password, or delete the user. Deleting a user removes all their private state (cascade). Shared intelligence they created stays; `created_by` becomes null.

## Data privacy

- Reading history, interests, annotations and interactions are private to each user. They are used only to rank that user's feed.
- The application has no screen that shows what an individual read or clicked. Administrators see run operations and aggregate counts only. Do not query user-specific tables to monitor employees.
- Shared intelligence (signals, insights, opportunities) is visible to all signed-in users.
- External content is stored as extracted text and metadata for analysis. Respect the terms of each source.
- API providers receive article text and organisation context for analysis. Check that the provider's data terms are acceptable (for example, no training on API data).

## Health checks

- `GET /api/status` (signed in): AI and search configuration, last successful run, next run.
- Logs: the worker writes one line per non-idle tick (`[scheduler] {...}`). API errors are logged as `[api]`.
- Alert if no run has succeeded or been partial for more than 24 hours.
