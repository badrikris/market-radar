import type { Db } from "@/lib/db/types";
import { seedValueChain } from "@/lib/value-chain/seed";
import { getSetting, setSetting } from "@/lib/repo/settings";
import { DEFAULT_SETTINGS } from "./defaults";
import { RETIRED_ORGANISATIONS, RETIRED_SOURCE_URLS, seedDefaults } from "./seed";

/**
 * Coverage profile: which market the defaults are tuned for. Version 2 narrows coverage to STM and
 * scholarly publishing, its horizontal and vertical adjacencies, and product management practice.
 *
 * Seeding only inserts missing rows, so a live database keeps the earlier defaults. This applies the
 * new defaults once per version, without deleting user data:
 * - adds new default organisations, sources, keywords and technologies;
 * - pauses retired general-technology feeds (their articles and signals stay);
 * - takes retired general AI platforms off the watchlist (their records stay);
 * - sets the feed mix, signal weights and ranking weights to the new defaults;
 * - raises the feed relevance floor and the evaluator's feed targets;
 * - updates the organisation description only if it is still the old default text.
 * Users, reading history, follows, opportunities, notes and other settings are not touched.
 */
export const COVERAGE_PROFILE_VERSION = 2;
export const COVERAGE_PROFILE_KEY = "coverage_profile";

/** The organisation description shipped before version 2. Replaced only when an admin has not edited it. */
const PREVIOUS_ORG_DESCRIPTION =
  "Technology and content services company in scholarly publishing. Seeks technology-led growth, direct technology revenue and diversification, across the publishing value chain and adjacent markets.";

export interface CoverageProfileResult {
  applied: boolean;
  version: number;
  previousVersion: number | null;
  changes: { sourcesPaused: number; organisationsUnwatched: number; settingsUpdated: string[] };
}

export async function coverageProfileVersion(db: Db): Promise<number | null> {
  const r = await db.query<{ value: { version?: number } }>("select value from app_settings where key = $1", [COVERAGE_PROFILE_KEY]);
  return r.rows[0]?.value?.version ?? null;
}

/** Idempotent: does nothing when the stored version is current, unless `force` is set. */
export async function applyCoverageProfile(db: Db, opts: { force?: boolean; now?: Date } = {}): Promise<CoverageProfileResult> {
  const previousVersion = await coverageProfileVersion(db);
  const none = { sourcesPaused: 0, organisationsUnwatched: 0, settingsUpdated: [] as string[] };
  if (!opts.force && previousVersion != null && previousVersion >= COVERAGE_PROFILE_VERSION) {
    return { applied: false, version: COVERAGE_PROFILE_VERSION, previousVersion, changes: none };
  }

  return db.tx(async (tx) => {
    await seedDefaults(tx);
    const paused = await tx.query("update sources set active = false where url = any($1::text[]) and active returning id", [RETIRED_SOURCE_URLS]);
    const unwatched = await tx.query("update organisations set on_watchlist = false where name = any($1::text[]) and on_watchlist returning id", [RETIRED_ORGANISATIONS]);

    const updated: string[] = [];
    for (const key of ["feed_mix", "signal_weights", "ranking_weights"] as const) {
      await setSetting(tx, key, DEFAULT_SETTINGS[key]);
      updated.push(key);
    }
    const limits = await getSetting(tx, "limits");
    if (limits.minRelevanceForFeed < DEFAULT_SETTINGS.limits.minRelevanceForFeed) {
      await setSetting(tx, "limits", { ...limits, minRelevanceForFeed: DEFAULT_SETTINGS.limits.minRelevanceForFeed });
      updated.push("limits");
    }
    const evaluation = await getSetting(tx, "evaluation");
    const t = DEFAULT_SETTINGS.evaluation.feedTargets;
    await setSetting(tx, "evaluation", {
      ...evaluation,
      feedTargets: {
        ...evaluation.feedTargets,
        minStrategicShareTop20: Math.max(evaluation.feedTargets.minStrategicShareTop20, t.minStrategicShareTop20),
        maxOffScopeShareTop20: t.maxOffScopeShareTop20,
      },
    });
    updated.push("evaluation");
    const org = await getSetting(tx, "org_context");
    if (org.description.trim() === PREVIOUS_ORG_DESCRIPTION) {
      await setSetting(tx, "org_context", { ...org, description: DEFAULT_SETTINGS.org_context.description });
      updated.push("org_context");
    }

    await tx.query(
      `insert into app_settings(key, value, updated_at) values ($1, $2, now())
       on conflict (key) do update set value = excluded.value, updated_at = now()`,
      [COVERAGE_PROFILE_KEY, JSON.stringify({ version: COVERAGE_PROFILE_VERSION, appliedAt: (opts.now ?? new Date()).toISOString() })],
    );
    return {
      applied: true,
      version: COVERAGE_PROFILE_VERSION,
      previousVersion,
      changes: { sourcesPaused: paused.rows.length, organisationsUnwatched: unwatched.rows.length, settingsUpdated: updated },
    };
  });
}

/** Start-up helper: seed an empty database, then bring the coverage profile up to date. Never throws. */
export async function ensureDefaults(db: Db, log: (m: string) => void = console.log): Promise<void> {
  try {
    const orgs = (await db.query<{ n: number }>("select count(*)::int as n from organisations")).rows[0].n;
    if (orgs === 0) {
      await seedDefaults(db);
      log("[defaults] seeded default organisations, sources and watchlists");
    }
    // Existing databases get the curated value chain once (idempotent; never overwrites edits).
    const segments = (await db.query<{ n: number }>("select count(*)::int as n from value_chain_segments")).rows[0].n;
    if (segments === 0) {
      await seedValueChain(db);
      log("[defaults] seeded the STM value chain, market sizes and sources");
    }
    const r = await applyCoverageProfile(db);
    if (r.applied) {
      log(`[defaults] applied coverage profile v${r.version} (STM focus): paused ${r.changes.sourcesPaused} general-technology feeds, unwatched ${r.changes.organisationsUnwatched} organisations, updated ${r.changes.settingsUpdated.join(", ")}`);
    }
  } catch (e) {
    log(`[defaults] could not apply defaults: ${e instanceof Error ? e.message : String(e)}`);
  }
}
