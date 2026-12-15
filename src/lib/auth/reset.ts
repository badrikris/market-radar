import type { Db } from "@/lib/db/types";
import type { SendEmail } from "@/lib/email/send";
import { hashPassword, hashToken, newToken, passwordProblems } from "./password";
import { AuthError, normaliseEmail } from "./users";

export const RESET_TOKEN_MINUTES = 60;
/** Reset emails per account per hour, so the form cannot be used to flood an inbox. */
export const RESET_EMAILS_PER_HOUR = 3;

/**
 * Emails a one-time reset link when the account exists. Resolves the same way whether or not it does,
 * so the form does not reveal which addresses have accounts.
 */
export async function requestPasswordReset(db: Db, emailRaw: string, opts: { send: SendEmail; baseUrl: string; now?: Date }): Promise<void> {
  const email = normaliseEmail(emailRaw);
  const now = opts.now ?? new Date();
  const user = (await db.query<{ id: string }>("select id from users where email = $1", [email])).rows[0];
  if (!user) return;
  const recent = (await db.query<{ n: number }>(
    "select count(*)::int as n from password_resets where user_id = $1 and created_at > $2", [user.id, new Date(now.getTime() - 3_600_000).toISOString()])).rows[0].n;
  if (recent >= RESET_EMAILS_PER_HOUR) return;
  const token = newToken();
  const expires = new Date(now.getTime() + RESET_TOKEN_MINUTES * 60_000);
  await db.query("insert into password_resets(id, user_id, created_at, expires_at) values ($1,$2,$3,$4)", [hashToken(token), user.id, now.toISOString(), expires.toISOString()]);
  const link = `${opts.baseUrl}/login/reset?token=${encodeURIComponent(token)}`;
  await opts.send({
    to: email,
    subject: "Reset your Market Radar password",
    text: [
      "Someone asked to reset the password for your Market Radar account.",
      "",
      `Set a new password here (the link works once, for ${RESET_TOKEN_MINUTES} minutes):`,
      link,
      "",
      "If you did not ask for this, ignore this email. Your password stays the same.",
    ].join("\n"),
  });
}

/** Sets a new password from a reset link. Uses the token once, signs the account out everywhere. */
export async function completePasswordReset(db: Db, token: string, password: string, now = new Date()): Promise<{ email: string }> {
  const problem = passwordProblems(password);
  if (problem) throw new AuthError(problem);
  const hash = await hashPassword(password);
  return db.tx(async (t) => {
    const row = (await t.query<{ user_id: string; email: string }>(
      `update password_resets r set used_at = $2 from users u
        where r.id = $1 and r.user_id = u.id and r.used_at is null and r.expires_at > $2
        returning r.user_id, u.email`, [hashToken(token), now.toISOString()])).rows[0];
    if (!row) throw new AuthError("This reset link is invalid or has expired. Ask for a new one.", 400);
    await t.query("update users set password_hash = $1 where id = $2", [hash, row.user_id]);
    await t.query("delete from sessions where user_id = $1", [row.user_id]);
    await t.query("update password_resets set used_at = $2 where user_id = $1 and used_at is null", [row.user_id, now.toISOString()]);
    await t.query("delete from login_attempts where email = $1 and not success", [row.email]);
    return { email: row.email };
  });
}
