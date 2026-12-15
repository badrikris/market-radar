import type { Db } from "@/lib/db/types";
import { hashPassword, hashToken, newToken, passwordProblems, verifyPassword } from "./password";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: "admin" | "user";
  assignedProducts: string[];
  previousVisitAt: string | null;
}

export class AuthError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export const SESSION_COOKIE = "mr_session";
export const SESSION_DAYS = 30;
const DUMMY_HASH = "scrypt$16384$c2FsdHNhbHRzYWx0c2FsdA==$ZHVtbXlkdW1teWR1bW15ZHVtbXlkdW1teWR1bW15ZHVtbXk=";

export function allowedDomains(env = process.env): string[] {
  return (env.ALLOWED_EMAIL_DOMAINS ?? "").split(",").map((d) => d.trim().toLowerCase()).filter(Boolean);
}

export function normaliseEmail(email: string) {
  return email.trim().toLowerCase();
}

export async function registerUser(db: Db, input: { email: string; name: string; password: string }, env = process.env): Promise<SessionUser> {
  const email = normaliseEmail(input.email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new AuthError("Enter a valid email address.");
  const domains = allowedDomains(env);
  if (domains.length && !domains.includes(email.split("@")[1])) throw new AuthError("Registration is limited to organisation email addresses.", 403);
  if (env.REGISTRATION_OPEN === "false") throw new AuthError("Self-registration is disabled. Ask an administrator for an account.", 403);
  const problem = passwordProblems(input.password);
  if (problem) throw new AuthError(problem);
  const admins = (env.ADMIN_EMAILS ?? "").split(",").map(normaliseEmail).filter(Boolean);
  const anyAdmin = (await db.query("select 1 from users where role = 'admin' limit 1")).rows.length > 0;
  // Bootstrap: listed admin emails are admins; with no list, the first account becomes the administrator.
  const role = admins.includes(email) || (!admins.length && !anyAdmin) ? "admin" : "user";
  const r = await db.query<{ id: string }>(
    "insert into users(email, name, password_hash, role) values ($1,$2,$3,$4) on conflict (email) do nothing returning id",
    [email, input.name.trim().slice(0, 120), await hashPassword(input.password), role],
  );
  if (!r.rows[0]) throw new AuthError("An account with this email already exists.", 409);
  await db.query("insert into user_preferences(user_id) values ($1) on conflict do nothing", [r.rows[0].id]);
  return { id: r.rows[0].id, email, name: input.name, role, assignedProducts: [], previousVisitAt: null };
}

/**
 * Sets a new password for an existing account (admin recovery from the command line).
 * Signs the account out everywhere and clears recent failed sign-in attempts.
 */
export async function resetPassword(db: Db, emailRaw: string, password: string): Promise<void> {
  const email = normaliseEmail(emailRaw);
  const problem = passwordProblems(password);
  if (problem) throw new AuthError(problem);
  const hash = await hashPassword(password);
  await db.tx(async (t) => {
    const r = await t.query<{ id: string }>("update users set password_hash = $1 where email = $2 returning id", [hash, email]);
    if (!r.rows[0]) throw new AuthError("No account with this email.", 404);
    await t.query("delete from sessions where user_id = $1", [r.rows[0].id]);
    await t.query("delete from login_attempts where email = $1 and not success", [email]);
  });
}

export async function authenticate(db: Db, emailRaw: string, password: string, ip?: string | null): Promise<SessionUser> {
  const email = normaliseEmail(emailRaw);
  const recentFails = (await db.query<{ n: number }>("select count(*)::int as n from login_attempts where email = $1 and not success and created_at > now() - interval '15 minutes'", [email])).rows[0].n;
  if (recentFails >= 10) throw new AuthError("Too many attempts. Try again in 15 minutes.", 429);
  const u = (await db.query<{ id: string; email: string; name: string; role: "admin" | "user"; password_hash: string | null; assigned_products: string[]; previous_visit_at: string | null }>(
    "select id, email, name, role, password_hash, assigned_products, previous_visit_at from users where email = $1", [email])).rows[0];
  // Always run the hash comparison so response time does not reveal whether the account exists.
  const ok = await verifyPassword(password, u?.password_hash ?? DUMMY_HASH);
  await db.query("insert into login_attempts(email, ip, success) values ($1,$2,$3)", [email, ip ?? null, ok && !!u]);
  if (!u || !ok) throw new AuthError("Email or password is incorrect.", 401);
  return { id: u.id, email: u.email, name: u.name, role: u.role, assignedProducts: u.assigned_products, previousVisitAt: u.previous_visit_at };
}

export async function createSession(db: Db, userId: string, userAgent?: string | null) {
  const token = newToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.query("insert into sessions(id, user_id, expires_at, user_agent) values ($1,$2,$3,$4)", [hashToken(token), userId, expires.toISOString(), userAgent?.slice(0, 200) ?? null]);
  await db.query("update users set previous_visit_at = last_seen_at, last_seen_at = now() where id = $1", [userId]);
  return { token, expires };
}

export async function userForToken(db: Db, token: string | undefined | null): Promise<SessionUser | null> {
  if (!token) return null;
  const r = await db.query<{ id: string; email: string; name: string; role: "admin" | "user"; assigned_products: string[]; previous_visit_at: string | null }>(
    `select u.id, u.email, u.name, u.role, u.assigned_products, u.previous_visit_at from sessions s join users u on u.id = s.user_id where s.id = $1 and s.expires_at > now()`,
    [hashToken(token)],
  );
  const u = r.rows[0];
  return u ? { id: u.id, email: u.email, name: u.name, role: u.role, assignedProducts: u.assigned_products, previousVisitAt: u.previous_visit_at } : null;
}

/** LOGIN_DISABLED=true turns sign-in off: every visitor uses one shared administrator account. */
export function loginDisabled(env = process.env): boolean {
  return env.LOGIN_DISABLED === "true";
}

const SHARED_EMAIL = "shared@market-radar.local";

/**
 * The account used by every visitor while sign-in is off: the first ADMIN_EMAILS account if it exists,
 * otherwise an existing administrator, otherwise a passwordless shared administrator created here.
 */
export async function sharedUser(db: Db, env = process.env): Promise<SessionUser> {
  type Row = { id: string; email: string; name: string; role: "admin" | "user"; assigned_products: string[]; previous_visit_at: string | null };
  const cols = "id, email, name, role, assigned_products, previous_visit_at";
  const first = (env.ADMIN_EMAILS ?? "").split(",").map(normaliseEmail).filter(Boolean)[0];
  let u = first ? (await db.query<Row>(`select ${cols} from users where email = $1`, [first])).rows[0] : undefined;
  u ??= (await db.query<Row>(`select ${cols} from users where role = 'admin' order by created_at limit 1`)).rows[0];
  if (!u) {
    await db.query("insert into users(email, name, role) values ($1, 'Shared', 'admin') on conflict (email) do nothing", [SHARED_EMAIL]);
    u = (await db.query<Row>(`select ${cols} from users where email = $1`, [SHARED_EMAIL])).rows[0];
    await db.query("insert into user_preferences(user_id) values ($1) on conflict do nothing", [u.id]);
  }
  return { id: u.id, email: u.email, name: u.name, role: "admin", assignedProducts: u.assigned_products, previousVisitAt: u.previous_visit_at };
}

/** The signed-in user for a session token, or the shared account while sign-in is off. */
export async function resolveUser(db: Db, token: string | undefined | null, env = process.env): Promise<SessionUser | null> {
  return loginDisabled(env) ? sharedUser(db, env) : userForToken(db, token);
}

export async function destroySession(db: Db, token: string) {
  await db.query("delete from sessions where id = $1", [hashToken(token)]);
}
