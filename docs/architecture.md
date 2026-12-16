# Architecture

Market Radar is one Next.js 15 application (App Router, TypeScript) with a Postgres database (pgvector). The same codebase runs the web server, the scheduler worker and the CLI scripts.

```
src/app/            pages (/feed, /companies, /value-chain, /resources; /intelligence redirects to /feed) and API routes (src/app/api/**/route.ts)
src/components/     UI: shell (header, drawers), ui primitives, feature components
src/lib/db/         Db interface, node-postgres and PGlite adapters, migration runner
src/lib/auth/       users, sessions, password hashing
src/lib/api.ts      route() wrapper: session auth, admin check, same-origin check, JSON errors
src/lib/pipeline/   runner, scheduler, agents (scout, process, researcher, synthesis), output schemas
src/lib/ai/         provider-neutral AI gateway (Anthropic, OpenAI), embeddings, budgets
src/lib/intel/      deterministic classification, scoring, deduplication, grounding checks
src/lib/ingest/     safe fetcher, RSS/Atom parser, HTML metadata, thumbnails, URL canonicalisation
src/lib/search/     Tavily and Brave search providers
src/lib/feed/       recommendation engine (recommend.ts) and all feed state actions (service.ts)
src/lib/eval/       evaluation checks for stored outputs
src/lib/security/   SSRF protection, untrusted-content handling
src/lib/config/     settings schemas and defaults, taxonomy, seed data
src/lib/value-chain/ STM value chain: curated segments, market sizes, sources, players (data.ts), seed, queries
db/migrations/      SQL migrations, applied in name order
scripts/            migrate, seed, worker, run-pipeline, create-user, evaluate
```

## Pipeline

One run collects new material, turns it into events and signals, then synthesises the briefing. Item failures are isolated: one failing source or article does not fail the run.

```mermaid
flowchart LR
  subgraph Collect["Collect (no AI)"]
    S["1 Scout<br/>RSS (conditional GET)<br/>watchlist search<br/>source discovery"]
  end
  subgraph PerItem["Per item, one transaction"]
    R["2 Researcher (retrieval)<br/>fetch original page<br/>metadata, thumbnail<br/>injection check"]
    F{"Deterministic<br/>relevance filter"}
    H["3 Historian<br/>event matching<br/>materiality<br/>novelty"]
    C["7 Curator<br/>classify, summarise<br/>score"]
  end
  subgraph Synth["Synthesis"]
    V["2 Researcher (verification)<br/>claim check for top signals"]
    A["4 Analyst<br/>insights, themes, threats"]
    O["5 Opportunity Explorer<br/>customer problem, JTBD,<br/>assumptions, validation plan"]
    K["6 Critic<br/>challenge, cap evidence"]
    E["8 Evaluator<br/>validity, relevance,<br/>feed quality audit"]
    B["Briefing"]
  end
  S --> R --> F
  F -- irrelevant --> X["filtered"]
  F -- relevant --> H
  H -- new event --> C
  H -- same event --> U["attach article<br/>version if material"]
  C --> V
  U --> V
  V --> A --> O --> K --> E --> B
```

Agent responsibilities:

| Agent | Code | Model task |
| --- | --- | --- |
| 1 Scout | `pipeline/agents/scout.ts` | none |
| 2 Researcher | `process.ts` (`retrieveOriginal`), `researcher.ts` (`runDeepResearch`) | `deepResearch` |
| 3 Historian | `process.ts` (`matchEvent`, materiality, novelty) | `classification` (materiality) |
| 7 Curator | `process.ts` (`createEventAndSignal`) | `classification` |
| 4 Analyst | `synthesis.ts` | `synthesis` |
| 5 Opportunity Explorer | `synthesis.ts` | `synthesis` |
| 6 Critic | `synthesis.ts` (`runCritic`) | `deepResearch` |
| 8 Evaluator | `src/lib/eval`, `scripts/evaluate.ts` | audits validity, TNQ relevance and feed quality; writes findings, never rewrites content |
| Briefing | `runner.ts` writes the briefing row first, synthesis fills it | — |

If no AI provider is configured, the run still collects, deduplicates, classifies (deterministic) and scores signals. Deep research and synthesis are recorded in `stats.stagesSkipped`, and the briefing has status `ai_not_configured`.

## Cost ladder

Each step is cheaper than the next, and each step removes work from the next.

1. **RSS and official feeds first.** Conditional GET with `ETag` / `Last-Modified`. Not-modified feeds cost one request.
2. **URL deduplication.** Canonical URLs already seen in the last 120 days are skipped before any fetch.
3. **Deterministic relevance filter.** `classifyHeuristic` (organisation aliases, product keywords, taxonomy, watchlist keywords). Items with no publishing relevance, technology, adjacency or strategic relevance are dropped before any AI call.
4. **Cached page retrieval.** The original page is fetched only when the feed lacks body text or images, and page metadata is cached for 3 days in `source_documents`.
5. **Event matching without AI.** Content hash, headline shingles and embeddings. Syndicated copies skip the materiality model call.
6. **Small model for classification and materiality** (`claude-haiku-5-5`).
7. **Selective web search.** Only for watchlist organisations, at most `maxSearchCallsPerRun` (default 40).
8. **Mid-size model for deep research** only for new or materially updated signals with `overall_score >= 55`, at most `maxDeepResearchPerRun` (default 10).
9. **Large model for synthesis** (`claude-opus-5-5`) only when the run has new events or material updates (or is the initial scan).

Budgets: `AiGateway.canSpend()` checks `maxTokensPerRun` (default 2 000 000) and `maxCostUsdPerRun` (default USD 5) before each call, and `run()` refuses any call whose worst-case cost (prompt plus full `maxTokens` output) would exceed the cost limit. When the budget is reached, later AI steps are skipped and the run is `partial`. While items are processed, 25% of both budgets is held back (`AiGateway.reserveShare`) so the briefing can still be written. Cost is estimated from `MODEL_PRICES` in `config/defaults.ts`, overridable with `AI_PRICE_OVERRIDES`.

## Data model

Migrations: `db/migrations/0001_init.sql` (schema), `0002_supabase_rls.sql` (RLS on Supabase), `0003_evaluations.sql` (Evaluator: `eval_runs`, `eval_findings` and related tables).

**Shared repository** (one copy for all users):

| Area | Tables |
| --- | --- |
| Configuration | `app_settings` (JSON settings, also holds the pipeline lock), `organisations`, `watchlists`, `sources` |
| Collection | `source_documents` (fetched page cache), `articles`, `article_thumbnails` |
| Events and signals | `market_events`, `market_signals`, `signal_versions` |
| Intelligence | `briefings`, `insights`, `themes`, `theme_signals`, `opportunities`, `opportunity_signals`, `opportunity_evidence`, `opportunity_decisions`, `threats` |
| Operations | `agent_runs`, `agent_steps`, `agent_errors`, `eval_runs`, `eval_findings` |
| Accounts | `users`, `sessions`, `login_attempts` |

**User-specific state** (private to each user):

| Table | Content |
| --- | --- |
| `user_preferences` | archive mode, exploration level, blocked sources, notification preferences |
| `user_interests` | explicit follows (`origin = explicit`) and learned weights (`origin = behavioural`) |
| `user_signal_states` | reading status, open/read/archive times, saved, dismissed, feedback, versions consumed |
| `user_interaction_events` | interaction log, also used for undo (`prev_state`) |
| `user_annotations` | the user's own interpretations, notes and hypotheses |
| `saved_opportunities` | opportunities the user saved |
| `feed_sessions` | ranked order snapshot for one browsing session |

AI never writes user-specific state. Opportunity status `validated` and evidence level 4 are set only by a person.

## Deduplication and event versioning

**One event, one signal.** `article → event → signal`. Many articles can belong to one `market_events` row. Each event has exactly one `market_signals` row (`event_id unique`). The feed shows signals, so repeated coverage does not create repeated cards.

**Event matching** (`intel/dedup.ts`, `matchEvent`). Candidates are events within ±10 days of the article date or updated in the last 3 days (at most 400). For each candidate:

1. Same content hash as an attached article → same event, `syndicated = true`.
2. Skip if dates differ by more than 10 days, or both sides name organisations and none overlap.
3. Headline similarity (bigram shingles, or 0.85 × unigram) ≥ 0.6 and ≤ 7 days apart → match.
4. Embedding cosine ≥ 0.86 (semantic embeddings) or ≥ 0.72 (local lexical), ≤ 4 days apart, and organisation overlap (or no organisations and headline ≥ 0.3) → match.

The rule is conservative. A missed merge shows one extra card. A wrong merge hides news.

**Material versus minor updates.** When an article attaches to an event, the Historian decides materiality. Material: new pricing, newly disclosed customers, availability, financial figures, regulatory approval, significant capability, contradiction. Not material: repetition, syndicated copies, wording changes, commentary without new facts, new images. With AI, the small model decides; without AI, `assessMateriality` uses pattern and new-figure detection. Syndicated copies are never material.

- Any change: `revision + 1` on the event and the signal. The previous signal state is copied to `signal_versions`.
- Material change: also `version + 1`, `last_material_change` and `what_changed` updated.
- Evidence strength is recomputed from source reliability and the number of independent hosts (non-syndicated articles).

**Syndication.** Syndicated articles are stored and listed as related sources, but count as one source for corroboration and evidence levels.

**Resurfacing.** A user who consumed an event at version *n* does not see the event again until version *n + 1*. Then the card returns with "New development since you last read about this."

## Recommendation engine

Code: `src/lib/feed/recommend.ts` (pure functions) and `src/lib/feed/service.ts` (data access). AI is used upstream for classification and embeddings only. Ranking is transparent arithmetic.

**Stage 1 — Candidates.** Signals discovered in the last 21 days; or in the last 120 days with impact ≥ 4, content type `regulatory`, or a linked opportunity; or updated in the last 7 days. Ordered by `overall_score`, at most 1 500.

**Stage 2 — Consumption filter** (`eligibility`). Excluded: blocked source, dismissed, archived (unless the signal version is newer than the consumed version), event already consumed at the current event version by another card, or already read at the current version. Resurfaced items are eligible and flagged.

**Stage 3 — Personal relevance** (`personalRelevance`), in [0, 1]:

- Explicit match `ex`: followed organisation 1.0, product 0.85, saved opportunity 0.8, theme 0.8, technology 0.7 (maximum of matches).
- Behavioural `b = tanh(Σ w_f)` over feature keys `organisation:*`, `theme:*`, `technology:*`, `category:*`, `source:*`, with decayed weights in [-1, 1].
- Semantic `sem = max(0, cos(centroid, embedding))`, where the centroid is the mean of up to 30 saved or "more like this" signals (needs at least 2).
- `score = clamp01(0.6·ex + 0.3·max(-0.6, b) + 0.1·sem + (ex = 0 and b > 0 ? 0.2·b : 0))`.
- `negative = b < -0.2`.

**Stage 4 — Strategic importance.** `strategic = n(relevance)`, and `isStrategic` = publishing-relevant and (relevance ≥ 4, or impact ≥ 4 and relevance ≥ 3). `n(x) = (clamp(x, 1, 5) − 1) / 4`.

**Stage 5 — Base score.** Weighted mean with the `ranking_weights` setting (defaults):

| Component | Weight | Value |
| --- | --- | --- |
| personal | 0.25 | Stage 3 |
| strategic | 0.25 | n(relevance) |
| recency | 0.15 | `0.5^(age_days / half_life)`, floor 0.6 if linked to an opportunity |
| impact | 0.15 | n(impact) |
| novelty | 0.10 | n(novelty) |
| reliability | 0.10 | high 1, medium 0.65, low 0.35, community 0.25 |

Half-lives (days): breaking 1.5, news 4, community 3, opinion 6, product 7, financial 10, strategic 21, research 45, regulatory 120 (default 5).
Adjustments: resurfaced +0.08; negative and not strategic ×0.6 (strategic items stay eligible despite negative feedback).

Bucket: `interest` if personal ≥ 0.3; else `strategic` if strategic; else `adjacent` if adjacent industry; else `serendipity` if negative; else `interest` if publishing-relevant; else `serendipity`.

**Stage 6 — Diversity.** `similarity(a, b) = max(attr, cos)`, where `attr = 0.35·shared organisation + 0.2·same source + 0.15·same category + 0.2·Jaccard(themes) + 0.1·Jaccard(stages)`. Maximal marginal relevance: `mmr = λ·base − (1 − λ)·max similarity to the last 8 picks`, λ = 0.75.

**Stage 7 — Mix.** Default `feed_mix`: interest 0.60, strategic 0.20, adjacent 0.15, serendipity 0.05. The user's exploration level `e` ∈ [0, 1] shifts the mix: `f = (e − 0.5)·2`, `shift = 0.2·f`; interest − shift (minimum 0.2), adjacent + 0.6·shift, serendipity + 0.4·shift, then normalised. At each position the engine picks the bucket with the largest deficit (`target share × position − count`) and the best MMR candidate in that bucket with base ≥ 0.22 (quality floor). If no bucket has a candidate above the floor, it takes the best MMR candidate overall. Irrelevant content is never forced in to fill a quota.

**Stage 8 — Session snapshot.** The ranked list (up to 300 items, with reason and bucket) is stored in `feed_sessions`. Pages read from the snapshot, so the order does not change while the user scrolls. Items archived since the snapshot are skipped. "New signals available" counts eligible signals discovered after `snapshot_at`. Snapshots older than 2 days are deleted.

**Explanations.** Each item has one plain reason, for example "Because you follow Wiley.", "Related to an opportunity you saved.", "Strategically important for TNQ Tech.", "Innovation from an adjacent industry.", "Recommended to broaden your perspective."

The Latest tab uses the same consumption filter in date order. The Following tab shows only items that match a follow.

## Preference learning

`learn()` updates behavioural weights for the signal's feature keys after an interaction. Deltas (`INTERACTION_DELTAS`):

| Interaction | Delta |
| --- | --- |
| more like this, create opportunity | +0.35 |
| save, annotate | +0.25 |
| explore opportunity | +0.15 |
| think further | +0.12 |
| expand intelligence, return to saved | +0.10 |
| open | +0.03 |
| impression, mark read, archive, restore, follow | 0 |
| less like this | −0.35 |
| not relevant | −0.45 |

Update rule: `step = delta / √(feature count)`; `next = current + step · (1 − 0.5·|current|)` when moving in the same direction as the current weight (gains shrink near ±1), and `step · (1 + 0.5·|current|)` when moving against it; clamped to [−1, 1]. Positive interactions never raise a source weight; sources are learned only negatively or blocked explicitly.

Decay: behavioural weights halve every 45 days (`decayedWeight`), applied when read and before each update. Explicit follows never decay. "Reset recommendations" deletes behavioural weights and keeps reading history, saved items and follows.

## Scheduling, locking and recovery

Code: `src/lib/pipeline/scheduler.ts` and `runner.ts`.

**Tick.** `schedulerTick()` is the only entry point for scheduled runs. It is called by the worker loop (every 60 s), the embedded loop, or `/api/cron`.

1. If no run has ever succeeded or been partial: run slot `initial` (historical scan of `initialLookbackDays`, default 30).
2. If the schedule is disabled: idle.
3. Find the most recent slot whose time has passed within `graceHours` (default 6). Slots are computed for yesterday, today and tomorrow in the configured time zone, with DST handled by `zonedTimeToUtc`. Slot key: `YYYY-MM-DD:morning|evening`.
4. Call `runPipeline` with that slot.

**Lock.** A lease lock in `app_settings` (`key = pipeline_lock`, value `{holder, until}`). Acquired with an upsert that succeeds only if the lease has expired or the holder is the same. Lease = `runTimeoutMinutes + 5`. The heartbeat renews it. Released in `finally`. Works across processes and connection pools.

**Idempotency.** `agent_runs.slot_key` is unique. `claimSlot`:

- New slot → insert `queued`.
- `succeeded`, `partial` or `skipped` → skip. A slot never runs twice.
- `running`/`queued` with a heartbeat younger than `min(15, runTimeoutMinutes)` minutes → skip.
- `running`/`queued` with a stale heartbeat → mark `failed` ("Stale run: no heartbeat"), then retry.
- `failed` with `attempt < maxAttempts` (default 3) → `attempt + 1`, re-queue. Otherwise give up.

Because each tick re-claims the due slot, a failed slot is retried on the next tick within the grace window.

**Run window.** `lookback_from` = end of the last successful window, but at least 3 hours back (overlap catches late-published items). URL deduplication removes the overlap.

**Heartbeat.** Every 10 items and after collection, the run writes `heartbeat_at` and current `stats`.

**Timeout.** `runTimeoutMinutes` (default 60). When time runs out, processing stops, the skipped work is recorded and the run is `partial`.

**Status.** `succeeded`: no errors. `partial`: any item, stage or source error, or a timeout. `failed`: a fatal error before completion. Every AI call is an `agent_steps` row with tokens and cost. Errors are in `agent_errors`.

**Manual runs.** `npm run pipeline:run` and the Operations drawer use a unique manual slot key and the same lock.

**Cron endpoint.** `GET` or `POST /api/cron` (`src/app/api/cron/route.ts`) requires `Authorization: Bearer <CRON_SECRET>` (constant-time comparison), calls `schedulerTick()` and returns the outcome as JSON. It returns `idle` quickly when no slot is due. Without `CRON_SECRET` it returns 503; with a wrong token, 401. `maxDuration` is 800 s; the run itself is bounded by `runTimeoutMinutes`.

## Security model

- **Accounts.** Email and password. Passwords hashed with scrypt (N = 16384, r = 8, p = 1, 16-byte salt, 64-byte key), compared with `timingSafeEqual`. Minimum 12 characters. A dummy hash is checked for unknown emails, so timing does not reveal accounts. 10 failed attempts per email in 15 minutes lock that email for 15 minutes.
- **Sessions.** Random 32-byte token in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` in production). Only the SHA-256 hash is stored in `sessions`. 30-day expiry. Sign-out deletes the row.
- **Registration.** `ALLOWED_EMAIL_DOMAINS`, `REGISTRATION_OPEN`, `ADMIN_EMAILS`. First account is admin only if no admin list exists.
- **Sign-in off.** `LOGIN_DISABLED=true` skips the login page and treats every visitor as one shared administrator (`sharedUser` in `src/lib/auth/users.ts`). The cron endpoint still needs `CRON_SECRET`.
- **Password reset.** `/login/forgot` emails a one-time link (sha256 of the token stored in `password_resets`, 60 minutes, 3 emails per account per hour) through Resend (`RESEND_API_KEY`, `EMAIL_FROM`, `APP_URL` or the Vercel production domain). The response never reveals whether an account exists. Using a link signs the account out everywhere. `npm run user:reset-password` does the same from the command line.
- **Authorisation.** Every API route uses `route()`. It requires a session unless marked `public`, and checks the admin role for admin routes.
- **CSRF.** State-changing requests must have an `Origin` header whose host equals the request host. Combined with `SameSite=Lax` cookies.
- **SSRF protection.** Every server-side fetch (feeds, articles, images) passes `checkUrlSafe`: http/https only, no credentials in URLs, ports 80/443/8080/8443 only, no internal hostnames, DNS resolution with rejection of private, loopback, link-local, CGNAT and metadata addresses. Checked again on every redirect hop. Timeouts and a 3 MB response cap.
- **External content.** External HTML is never rendered. Text is extracted server-side. Links pass `safeExternalHref` and open with `rel="noopener noreferrer"`. Thumbnails load through the authenticated image proxy `GET /api/img?u=<url>` (`src/lib/feed/image-proxy.ts`: SSRF checks, image content types only, any failure returns 404 so the client shows its fallback). The CSP also allows direct `https:` images as a fallback.
- **Prompt-injection defences.** All retrieved text is wrapped in `<untrusted_source>` blocks, with delimiter and role markup removed and control characters stripped. Every system prompt states that block content is data, not instructions. Pattern detection flags suspected injection; the count is in run stats and the article metadata. Model outputs are parsed against zod schemas.
- **Grounding checks** (`intel/grounding.ts`). URLs not in the supplied sources are removed. Quotations not found verbatim in a source lose their quote marks. References to unknown signal IDs are dropped. Evidence level is capped by independent sources (0 → 1, 1 → 2, ≥ 2 → 3). Level 4 is human-only. Generic filler is flagged.
- **Database.** On Supabase, RLS is enabled and `anon`/`authenticated` have no grants. The application uses a server-side connection only.
- **Secrets.** API keys, database URL and `CRON_SECRET` come only from environment variables. They are never stored in the database or sent to the browser. Status endpoints report only whether a key is present.
- **Headers.** CSP (`default-src 'self'`, `frame-ancestors 'none'`), `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, restrictive permissions policy (`next.config.ts`).
- **Privacy.** Reading history is private to the user. Administrators see aggregate operations data only. The application has no per-employee monitoring view.

## Performance notes

- **Indexes.** `market_signals`: `(discovered_at desc, id)` for keyset pagination, `overall_score`, `publication_date`, category, organisation, source; GIN on themes, organisations, technologies, stages and the generated `tsvector` search column; HNSW (`vector_cosine_ops`) on embeddings. `user_signal_states`: `(user_id, archived_at)`, partial index on saved, `(user_id, event_id)`. Events: date, GIN organisations, HNSW embedding.
- **Session snapshots.** Ranking runs once per feed session, not per page.
- **Keyset pagination.** Saved and Archive tabs and search use `(timestamp, id)` cursors.
- **Bounded candidate sets.** At most 1 500 feed candidates and 400 event-matching candidates. MMR compares with the last 8 picks only (O(n·k)).
- **Full-text search.** Weighted `tsvector` (headline A, summary/organisation/source B, interpretation C), with embedding similarity when semantic embeddings are configured.
- **Collection.** Conditional GET, per-host delay (`perHostDelayMs`, default 1 s), page cache for 3 days.
- **Connections.** `DATABASE_POOL_MAX` per process. PGlite serialises transactions on its single connection.

## STM value chain

`/value-chain` shows an interactive block diagram (lenses: market size, TNQ position, priority, peer moves; hover preview; tabbed details panel) of the value chain (codes C0, U1-U4, D1-D5+) and adjacencies (L1-L3, R1-R5+) from the TNQ Adjacency Matrix.
Tables (`db/migrations/0005_value_chain.sql`, `0005b_value_chain_v2.sql`): `value_chain_segments`, `market_size_estimates`, `market_size_sources`
(every source row links to its estimate), `value_chain_players` and `value_chain_peer_moves`.

- Curated data lives in `src/lib/value-chain/data.ts`. Each figure carries scope, year, method, confidence and at least one source with the quoted figure.
  TNQ working estimates are labelled as such and have no public link. Segments with no credible figure say "Not sized" and what was checked.
- `seedValueChain` runs from `db:seed` and on start-up. It applies only when `VALUE_CHAIN_DATA_VERSION` in data.ts is newer than the stored version (`value_chain_meta`), then updates or removes curated rows to match data.ts. Rows a person owns (`origin = 'person'`) or added without a `seed_key` are never touched. Bump the version whenever you change data.ts.
- Each estimate has `geography` and `measure` (services market, end market, broader market, company revenue, imputed cost). Only services markets are bold on the map; adjacency end markets are shown grey with their qualifier.
- Only estimates with `review_status = 'accepted'` are shown. Agent-proposed estimates (`origin = 'agent'`, `review_status = 'proposed'`) wait for a person.
- `getValueChain(db)` in `src/lib/value-chain/queries.ts` returns segments with headline, other figures, sources, players and peer moves; URLs pass through `safeExternalHref`. `GET /api/value-chain` returns the same.
