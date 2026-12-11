/** Applies pending SQL migrations. Usage: npm run db:migrate */
import { runMigrations } from "@/lib/db/migrate";
import { describeDb, openDb } from "./_env";

async function main() {
  const db = await openDb({ migrate: false });
  console.log(`Database: ${describeDb()}`);
  const applied = await runMigrations(db);
  console.log(applied.length ? `Applied ${applied.length} migration(s):\n  ${applied.join("\n  ")}` : "Database is up to date (no pending migrations).");
  await db.close();
}

main().catch((e) => {
  console.error("Migration failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
