/**
 * Applies the current coverage profile (STM focus) to an existing database. Runs automatically once per
 * profile version at start-up and before CLI runs; use this to apply it by hand, or with --force to
 * re-apply it after admins changed the feed mix or weights. Never deletes user data.
 * Usage: npm run coverage:apply [-- --force]
 */
import { applyCoverageProfile } from "@/lib/config/coverage";
import { describeDb, openDb } from "./_env";

async function main() {
  const db = await openDb({ migrate: true });
  console.log(`Database: ${describeDb()}`);
  const r = await applyCoverageProfile(db, { force: process.argv.includes("--force") });
  if (!r.applied) console.log(`Coverage profile v${r.version} is already applied. Use --force to apply it again.`);
  else console.log(`Applied coverage profile v${r.version}. Paused feeds: ${r.changes.sourcesPaused}. Unwatched organisations: ${r.changes.organisationsUnwatched}. Settings updated: ${r.changes.settingsUpdated.join(", ")}.`);
  await db.close();
}

main().catch((e) => {
  console.error("Applying the coverage profile failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
