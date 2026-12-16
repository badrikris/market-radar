# CLAUDE.md — contributor guide

Market Radar: market intelligence and opportunity discovery for TNQ Tech product managers. Next.js 15 App Router, React 19, TypeScript strict, Tailwind v4, Radix, zod v4, Postgres + pgvector (node-postgres) or embedded PGlite.

## Commands

```bash
npm run dev            # dev server; embedded PGlite in .data/pglite when DATABASE_URL is empty
npm test               # vitest; in-memory PGlite, fake fetch and fake AI provider, no network
npx vitest run tests/<file>.test.ts
npm run typecheck      # tsc --noEmit
npm run lint
npm run db:migrate     # apply db/migrations/*.sql in name order
npm run db:seed        # organisations, sources, watchlists, default settings (idempotent)
npm run coverage:apply # apply the current coverage profile (STM focus) to an existing database; --force to re-apply
npm run worker         # scheduler loop, only needed when the schedule is enabled (off by default; Run now is the default trigger)
npm run pipeline:run   # one manual run
npm run user:create
```

PGlite is single-process: do not run a script against the same `PGLITE_DIR` while `npm run dev` is running.

## Architecture map

- `db/migrations/0001_init.sql` — the full schema. Read it before touching data code. New schema changes go in a new numbered file; never edit an applied migration.
- `src/lib/db/` — `Db` interface (`query`, `tx`, `exec`); `getDb()` is server-only.
- `src/lib/api.ts` — `route(fn, { admin?, public? })` for every API handler (auth, same-origin check, JSON errors); `body(req, schema)` for input.
- `src/lib/auth/` — scrypt passwords, hashed session tokens, `getCurrentUser()`.
- `src/lib/config/` — settings schemas and defaults (`defaults.ts`), taxonomy, seed data. Settings live in `app_settings`; read with `getSetting`/`getAllSettings`.
- `src/lib/pipeline/` — `runner.ts` (lock, slot claim, stages, stats), `scheduler.ts` (slots, tick, loop), `agents/` (scout, process = researcher/historian/curator, researcher, synthesis = analyst/opportunity explorer/critic), `schemas.ts` (zod schemas for model output).
- `src/lib/ai/` — `AiGateway` (model routing by task, budgets, cost estimate), Anthropic and OpenAI providers, embeddings (local lexical, OpenAI, Voyage; 1024 dims).
- `src/lib/intel/` — deterministic classification, scoring, event dedup and materiality, grounding checks.
- `src/lib/ingest/` — SSRF-safe fetcher, RSS parser, metadata, thumbnails, URL canonicalisation.
- `src/lib/feed/recommend.ts` — pure ranking functions (stages 2–7, explanations, preference learning). `service.ts` — all feed state actions. Use these; do not write feed state elsewhere.
- `src/lib/eval/` — evaluation checks; `scripts/evaluate.ts`.
- `src/lib/security/` — `url-safety.ts` (`checkUrlSafe`, `safeExternalHref`), `untrusted.ts` (wrap web text for prompts, injection detection).
- Pages, in nav order: `src/app/feed` (Market Feed), `src/app/companies` (Companies; read model `src/lib/intel/companies.ts`), `src/app/value-chain` (Value Chain), `src/app/resources` (Resources). `/intelligence` only redirects to the feed (the Market Intelligence page was removed). Run now pieces: `src/lib/pipeline/pieces.ts` (list) and `piece-runners.ts` (code per piece). `src/components/shell` — header, `AppShell`, drawers (`openDrawer("settings" | "admin")`). `src/components/ui` — primitives.
- `docs/` — architecture, product principles, operations, sources.

## Rules

1. **Never fabricate data.** No sample or demo market data in the UI, seeds or fallbacks. When a credential is missing, show a configuration-required state that names the missing setting.
2. **Facts separate from interpretation.** AI text goes in interpretation fields and is labelled "AI interpretation". Factual summaries must come from sources.
3. **Every claim links to its source.** External links only through `safeExternalHref`, with `target="_blank" rel="noopener noreferrer"`. Never render external HTML (`dangerouslySetInnerHTML` with fetched content is forbidden).
4. **Evidence levels.** 1 Hypothesis, 2 Emerging signal, 3 Supported insight, 4 Validated opportunity. AI output is capped with `capEvidenceLevel`. Only a person (admin or authorised user) sets level 4 or status `validated`.
5. **Untrusted content.** Pass all fetched text to models through `wrapUntrusted` and include `UNTRUSTED_PREAMBLE` in the system prompt. Validate model output with zod and run grounding checks (`groundDeep`, `filterKnownIds`) before storing.
6. **Server-side fetches** go through `createFetcher` / `checkUrlSafe`. Do not call `fetch` on user- or feed-supplied URLs directly.
7. **Secrets only from `process.env`** on the server. Never store keys in the database, never send them to the client, never import server-only modules into `"use client"` components.
8. **API routes** use `route()`, `export const dynamic = "force-dynamic"`, and zod-validated bodies. Next 15: `params` and `searchParams` are Promises.
9. **Pipeline changes** must keep runs idempotent (slot keys, lease lock), isolate item failures, record steps and errors, and respect `canSpend()` budgets. Cheapest step first (cost ladder).
10. **Privacy.** Reading history and interests are private to each user. Do not build per-employee monitoring views.
11. **Collection ethics.** Do not bypass paywalls, logins or robots directives. Do not collect LinkedIn.
12. **Product framing.** Opportunities state a customer problem and job to be done; assumptions are tagged value/usability/feasibility/viability; validation plans test the riskiest assumption first.
13. **UI.** Understated editorial design, accent `#059dc6` (`brand` tokens), `bg-surface`/`text-fg`/`text-muted`, light and dark, accessible labels and keyboard focus, no decorative animation.
14. **Tests.** Add or update tests in `tests/` using `tests/helpers.ts` (`testDb`, `fakeFetch`, `rss`, `fakeProvider`, `makeUser`, `deps`). Tests must not use the network.
15. **Writing.** Short, plain English in UI text and docs. No hype.
