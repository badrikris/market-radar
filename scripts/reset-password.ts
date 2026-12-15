/**
 * Sets a new password for an existing account and signs it out everywhere.
 * Usage: npm run user:reset-password -- --email a@tnqtech.com
 * The new password is read from a hidden prompt (or MR_PASSWORD, or the first line of stdin).
 * Uses DATABASE_URL from the environment or .env.local, like the other scripts.
 */
import { resetPassword } from "@/lib/auth/users";
import { arg, describeDb, openDb } from "./_env";
import { readPassword } from "./_password";

async function main() {
  const email = arg("email");
  if (!email || email === "true") throw new Error("--email is required");
  const db = await openDb();
  console.log(`Database: ${describeDb()}`);
  const password = await readPassword();
  await resetPassword(db, email, password);
  console.log(`Password updated for ${email.trim().toLowerCase()}. Existing sessions were signed out.`);
  await db.close();
}

main().catch((e) => {
  console.error("Could not reset password:", e instanceof Error ? e.message : e);
  process.exit(1);
});
