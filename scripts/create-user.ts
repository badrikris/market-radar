/**
 * Creates a user account from the command line (works even when self-registration is disabled).
 * Usage: MR_PASSWORD='…' npm run user:create -- --email a@tnq.co.in --name "A Person" [--admin]
 * Without MR_PASSWORD the password is read from stdin (first line), e.g. a hidden prompt or a pipe.
 */
import { registerUser, normaliseEmail } from "@/lib/auth/users";
import { arg, openDb } from "./_env";
import { readPassword } from "./_password";

async function main() {
  const email = arg("email");
  const name = arg("name") ?? "";
  const admin = process.argv.includes("--admin");
  if (!email || email === "true") throw new Error("--email is required");
  const password = await readPassword();
  const db = await openDb({ migrate: true });
  const env = { ...process.env, REGISTRATION_OPEN: "true", ALLOWED_EMAIL_DOMAINS: "" } as NodeJS.ProcessEnv;
  const user = await registerUser(db, { email, name: name === "true" ? "" : name, password }, env);
  if (admin && user.role !== "admin") await db.query("update users set role = 'admin' where email = $1", [normaliseEmail(email)]);
  console.log(`Created ${admin || user.role === "admin" ? "administrator" : "user"} ${user.email}`);
  await db.close();
}

main().catch((e) => {
  console.error("Could not create user:", e instanceof Error ? e.message : e);
  process.exit(1);
});
