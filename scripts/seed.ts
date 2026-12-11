/** Seeds default organisations, RSS sources, keywords and technologies. Idempotent; never overwrites admin edits. */
import { seedDefaults } from "@/lib/config/seed";
import { describeDb, openDb } from "./_env";

async function main() {
  const db = await openDb({ migrate: true });
  console.log(`Database: ${describeDb()}`);
  await seedDefaults(db);
  const count = async (t: string) => (await db.query<{ n: number }>(`select count(*)::int as n from ${t}`)).rows[0].n;
  console.log(`Seeded. organisations=${await count("organisations")} sources=${await count("sources")} watchlists=${await count("watchlists")}`);
  await db.close();
}

main().catch((e) => {
  console.error("Seed failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
