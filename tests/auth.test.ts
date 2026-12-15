import { describe, expect, it } from "vitest";
import { testDb, makeUser } from "./helpers";
import { authenticate, AuthError, createSession, destroySession, loginDisabled, registerUser, resetPassword, resolveUser, userForToken } from "@/lib/auth/users";
import { hashToken } from "@/lib/auth/password";
import { completePasswordReset, requestPasswordReset } from "@/lib/auth/reset";
import { appBaseUrl, createEmailSender, emailMissingSettings } from "@/lib/email/send";
import { RegisterInput, roleChangeProblem, safeNext, validateAdminSetting } from "@/lib/admin/validation";
import { setUserRole, updateAdminSetting, updatePreferences, getMe } from "@/lib/admin/service";
import { DEFAULT_SETTINGS } from "@/lib/config/defaults";
import { getSetting } from "@/lib/repo/settings";

const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;
const PW = "correct horse battery staple";

async function expectAuthError(p: Promise<unknown>, status: number) {
  const e = await p.then(() => null, (x) => x);
  expect(e).toBeInstanceOf(AuthError);
  expect((e as AuthError).status).toBe(status);
  return e as AuthError;
}

describe("registration", () => {
  it("makes the first account the administrator when no ADMIN_EMAILS are configured", async () => {
    const db = await testDb();
    const a = await registerUser(db, { email: "First@Example.com", name: "First", password: PW }, env({}));
    const b = await registerUser(db, { email: "second@example.com", name: "Second", password: PW }, env({}));
    expect(a.role).toBe("admin");
    expect(a.email).toBe("first@example.com");
    expect(b.role).toBe("user");
    const prefs = (await db.query("select 1 from user_preferences where user_id = $1", [b.id])).rows;
    expect(prefs).toHaveLength(1);
  });

  it("uses ADMIN_EMAILS when configured", async () => {
    const db = await testDb();
    const e = env({ ADMIN_EMAILS: "boss@example.com, other@example.com" });
    expect((await registerUser(db, { email: "staff@example.com", name: "S", password: PW }, e)).role).toBe("user");
    expect((await registerUser(db, { email: "BOSS@example.com", name: "B", password: PW }, e)).role).toBe("admin");
  });

  it("restricts registration to organisation domains", async () => {
    const db = await testDb();
    const e = env({ ALLOWED_EMAIL_DOMAINS: "tnq.co.in, tnqtech.com" });
    const err = await expectAuthError(registerUser(db, { email: "x@gmail.com", name: "X", password: PW }, e), 403);
    expect(err.message).toMatch(/organisation email/i);
    await expectAuthError(registerUser(db, { email: "x@evil.tnq.co.in.example.com", name: "X", password: PW }, e), 403);
    expect((await registerUser(db, { email: "pm@TNQTECH.com", name: "PM", password: PW }, e)).email).toBe("pm@tnqtech.com");
  });

  it("rejects short passwords, duplicates and closed registration", async () => {
    const db = await testDb();
    await expectAuthError(registerUser(db, { email: "a@example.com", name: "A", password: "short-pw" }, env({})), 400);
    await registerUser(db, { email: "a@example.com", name: "A", password: PW }, env({}));
    await expectAuthError(registerUser(db, { email: "A@example.com", name: "A", password: PW }, env({})), 409);
    await expectAuthError(registerUser(db, { email: "b@example.com", name: "B", password: PW }, env({ REGISTRATION_OPEN: "false" })), 403);
    expect(RegisterInput.safeParse({ email: "a@b.co", name: "A", password: "elevenchars" }).success).toBe(false);
    expect(RegisterInput.safeParse({ email: "a@b.co", name: "A", password: "twelve-chars" }).success).toBe(true);
  });
});

describe("login", () => {
  it("authenticates with the correct password and rejects a wrong one", async () => {
    const db = await testDb();
    await makeUser(db, "pm@example.com");
    const u = await authenticate(db, " PM@example.com ", PW, "10.0.0.1");
    expect(u.email).toBe("pm@example.com");
    const err = await expectAuthError(authenticate(db, "pm@example.com", "wrong password here"), 401);
    // Same message for unknown accounts, so login does not reveal which emails exist.
    const err2 = await expectAuthError(authenticate(db, "nobody@example.com", PW), 401);
    expect(err.message).toBe(err2.message);
  });

  it("rate-limits an account after 10 failed attempts, even with the right password", async () => {
    const db = await testDb();
    await makeUser(db, "pm@example.com");
    for (let i = 0; i < 10; i++) await expectAuthError(authenticate(db, "pm@example.com", `wrong-${i}-xxxxxxxx`), 401);
    await expectAuthError(authenticate(db, "pm@example.com", PW), 429);
    // Attempts older than the window no longer count.
    await db.query("update login_attempts set created_at = now() - interval '16 minutes'");
    expect((await authenticate(db, "pm@example.com", PW)).email).toBe("pm@example.com");
  });
});

describe("sessions", () => {
  it("stores only a hash of the token and resolves the user until expiry", async () => {
    const db = await testDb();
    const u = await makeUser(db, "pm@example.com");
    const { token, expires } = await createSession(db, u.id, "vitest");
    expect(expires.getTime() - Date.now()).toBeGreaterThan(29 * 86_400_000);
    const row = (await db.query<{ id: string }>("select id from sessions")).rows[0];
    expect(row.id).toBe(hashToken(token));
    expect(row.id).not.toBe(token);
    expect((await userForToken(db, token))?.id).toBe(u.id);
    expect(await userForToken(db, "forged-token")).toBeNull();
    expect(await userForToken(db, undefined)).toBeNull();
    await db.query("update sessions set expires_at = now() - interval '1 second'");
    expect(await userForToken(db, token)).toBeNull();
  });

  it("logout deletes the session", async () => {
    const db = await testDb();
    const u = await makeUser(db, "pm@example.com");
    const { token } = await createSession(db, u.id);
    await destroySession(db, token);
    expect(await userForToken(db, token)).toBeNull();
    expect((await db.query("select 1 from sessions")).rows).toHaveLength(0);
  });
});

describe("post-login redirect", () => {
  it("only allows same-site relative paths", () => {
    expect(safeNext("/opportunities/123?x=1")).toBe("/opportunities/123?x=1");
    expect(safeNext(undefined)).toBe("/feed");
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "/login?next=/x", "/api/me", "feed", "/x\nSet-Cookie: a"]) {
      expect(safeNext(bad)).toBe("/feed");
    }
  });
});

describe("administrator authorisation", () => {
  it("never demotes the last administrator", async () => {
    expect(roleChangeProblem("admin", "user", 1)).toMatch(/at least one administrator/i);
    expect(roleChangeProblem("admin", "user", 2)).toBeNull();
    expect(roleChangeProblem("user", "admin", 1)).toBeNull();

    const db = await testDb();
    const admin = await makeUser(db, "admin@example.com", "admin");
    const user = await makeUser(db, "user@example.com");
    await expectAuthError(setUserRole(db, admin.id, "user"), 409);
    await setUserRole(db, user.id, "admin");
    await setUserRole(db, admin.id, "user");
    const roles = (await db.query<{ email: string; role: string }>("select email, role from users order by email")).rows;
    expect(roles).toEqual([{ email: "admin@example.com", role: "user" }, { email: "user@example.com", role: "admin" }]);
    await expectAuthError(setUserRole(db, user.id, "user"), 409);
  });
});

describe("settings validation", () => {
  it("requires weight groups to sum to 1", () => {
    expect(validateAdminSetting("ranking_weights", DEFAULT_SETTINGS.ranking_weights).ok).toBe(true);
    const bad = validateAdminSetting("ranking_weights", { ...DEFAULT_SETTINGS.ranking_weights, personal: 0.9 });
    expect(bad.ok).toBe(false);
    expect(validateAdminSetting("feed_mix", { interest: 0.6, strategic: 0.2, adjacent: 0.1, practice: 0.05, serendipity: 0.06 }).ok).toBe(true); // within tolerance
    expect(validateAdminSetting("feed_mix", { interest: 1.2, strategic: -0.2, adjacent: 0, practice: 0, serendipity: 0 }).ok).toBe(false);
    expect(validateAdminSetting("signal_weights", { strategicRelevance: 1 }).ok).toBe(false); // missing keys
  });

  it("validates the schedule (time zone, times, duplicate kinds, ranges)", () => {
    const s = DEFAULT_SETTINGS.schedule;
    expect(validateAdminSetting("schedule", s).ok).toBe(true);
    expect(validateAdminSetting("schedule", { ...s, timezone: "Mars/Olympus" }).ok).toBe(false);
    expect(validateAdminSetting("schedule", { ...s, runs: [{ kind: "morning", time: "25:00" }] }).ok).toBe(false);
    expect(validateAdminSetting("schedule", { ...s, runs: [{ kind: "morning", time: "07:00" }, { kind: "morning", time: "08:00" }] }).ok).toBe(false);
    expect(validateAdminSetting("schedule", { ...s, initialLookbackDays: 365 }).ok).toBe(false);
    expect(validateAdminSetting("ai", { ...DEFAULT_SETTINGS.ai, provider: "gemini" }).ok).toBe(false);
  });

  it("writes through setSetting and records who changed it", async () => {
    const db = await testDb();
    const admin = await makeUser(db, "admin@example.com", "admin");
    await updateAdminSetting(db, "limits", { ...DEFAULT_SETTINGS.limits, maxCostUsdPerRun: 2 }, admin.id);
    expect((await getSetting(db, "limits")).maxCostUsdPerRun).toBe(2);
    const row = (await db.query<{ updated_by: string }>("select updated_by from app_settings where key = 'limits'")).rows[0];
    expect(row.updated_by).toBe(admin.id);
    await expectAuthError(updateAdminSetting(db, "feed_mix", { interest: 1, strategic: 1, adjacent: 0, serendipity: 0 }, admin.id), 400);
  });

  it("validates assigned products against the organisation context", async () => {
    const db = await testDb();
    const u = await makeUser(db, "pm@example.com");
    await expectAuthError(updatePreferences(db, u.id, { assignedProducts: ["Not A Product"] }), 400);
    await updatePreferences(db, u.id, { assignedProducts: ["Proof Central", "Integrity Central"], explorationLevel: 0.8, archiveMode: "on_confirm", notifications: { briefing: false } });
    const me = await getMe(db, u);
    expect(me.assignedProducts).toEqual(["Proof Central", "Integrity Central"]);
    expect(me.preferences).toMatchObject({ explorationLevel: 0.8, archiveMode: "on_confirm", notifications: { briefing: false, material_updates: true } });
    expect(me.options.products.map((p) => p.name)).toContain("Proof Central");
  });
});

describe("password reset", () => {
  it("sets a new password, signs the account out everywhere and clears failed attempts", async () => {
    const db = await testDb();
    const u = await registerUser(db, { email: "admin@example.com", name: "A", password: PW }, env({}));
    const { token } = await createSession(db, u.id);
    await expectAuthError(authenticate(db, "admin@example.com", "wrong password here"), 401);
    const NEW = "a brand new long password";
    await resetPassword(db, "Admin@Example.com ", NEW);
    expect(await userForToken(db, token)).toBeNull();
    const fails = (await db.query("select 1 from login_attempts where email = $1 and not success", ["admin@example.com"])).rows;
    expect(fails).toHaveLength(0);
    await expectAuthError(authenticate(db, "admin@example.com", PW), 401);
    expect((await authenticate(db, "admin@example.com", NEW)).role).toBe("admin");
  });

  it("rejects unknown accounts and short passwords without changing anything", async () => {
    const db = await testDb();
    await registerUser(db, { email: "a@example.com", name: "A", password: PW }, env({}));
    await expectAuthError(resetPassword(db, "nobody@example.com", "long enough password"), 404);
    await expectAuthError(resetPassword(db, "a@example.com", "short"), 400);
    expect((await authenticate(db, "a@example.com", PW)).email).toBe("a@example.com");
  });
});

describe("password reset by email", () => {
  const BASE = "https://radar.example.com";
  function outbox() {
    const sent: { to: string; subject: string; text: string }[] = [];
    const send = async (m: { to: string; subject: string; text: string }) => { sent.push(m); };
    const tokenOf = (i = sent.length - 1) => new URL(/https:\/\/\S+/.exec(sent[i].text)![0]).searchParams.get("token")!;
    return { sent, send, tokenOf };
  }

  it("emails a one-time link that sets a new password and signs out other sessions", async () => {
    const db = await testDb();
    const u = await registerUser(db, { email: "pm@example.com", name: "P", password: PW }, env({}));
    const { token: session } = await createSession(db, u.id);
    const box = outbox();
    await requestPasswordReset(db, " PM@example.com", { send: box.send, baseUrl: BASE });
    expect(box.sent).toHaveLength(1);
    expect(box.sent[0].to).toBe("pm@example.com");
    expect(box.sent[0].text).toContain(`${BASE}/login/reset?token=`);
    const token = box.tokenOf();
    const stored = (await db.query<{ id: string }>("select id from password_resets")).rows[0].id;
    expect(stored).toBe(hashToken(token));
    expect(stored).not.toBe(token);

    const NEW = "another long new password";
    expect((await completePasswordReset(db, token, NEW)).email).toBe("pm@example.com");
    expect(await userForToken(db, session)).toBeNull();
    expect((await authenticate(db, "pm@example.com", NEW)).email).toBe("pm@example.com");
    await expectAuthError(completePasswordReset(db, token, "yet another password"), 400);
  });

  it("sends nothing for unknown emails and limits emails per hour", async () => {
    const db = await testDb();
    await registerUser(db, { email: "a@example.com", name: "A", password: PW }, env({}));
    const box = outbox();
    await requestPasswordReset(db, "nobody@example.com", { send: box.send, baseUrl: BASE });
    expect(box.sent).toHaveLength(0);
    for (let i = 0; i < 5; i++) await requestPasswordReset(db, "a@example.com", { send: box.send, baseUrl: BASE });
    expect(box.sent).toHaveLength(3);
  });

  it("rejects expired links and short passwords, and earlier links stop working after a reset", async () => {
    const db = await testDb();
    await registerUser(db, { email: "a@example.com", name: "A", password: PW }, env({}));
    const box = outbox();
    const past = new Date(Date.now() - 2 * 3_600_000);
    await requestPasswordReset(db, "a@example.com", { send: box.send, baseUrl: BASE, now: past });
    await expectAuthError(completePasswordReset(db, box.tokenOf(0), "long enough password"), 400);
    await requestPasswordReset(db, "a@example.com", { send: box.send, baseUrl: BASE });
    await requestPasswordReset(db, "a@example.com", { send: box.send, baseUrl: BASE });
    await expectAuthError(completePasswordReset(db, box.tokenOf(1), "short"), 400);
    await completePasswordReset(db, box.tokenOf(2), "long enough password");
    await expectAuthError(completePasswordReset(db, box.tokenOf(1), "another long password"), 400);
  });

  it("names the missing email settings and calls the provider with the configured sender", async () => {
    expect(emailMissingSettings(env({}))).toEqual(["RESEND_API_KEY", "EMAIL_FROM", "APP_URL"]);
    expect(emailMissingSettings(env({ RESEND_API_KEY: "k", EMAIL_FROM: "Radar <radar@example.com>", VERCEL_PROJECT_PRODUCTION_URL: "radar.example.com" }))).toEqual([]);
    expect(appBaseUrl(env({ APP_URL: "https://radar.example.com/some/path" }))).toBe("https://radar.example.com");
    expect(appBaseUrl(env({ APP_URL: "javascript:alert(1)" }))).toBeNull();
    const calls: { url: string; init: RequestInit }[] = [];
    const fakeHttp = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response("{}", { status: 200 }); }) as unknown as typeof fetch;
    await createEmailSender(env({ RESEND_API_KEY: "k", EMAIL_FROM: "radar@example.com" }), fakeHttp)({ to: "a@example.com", subject: "S", text: "T" });
    expect(calls[0].url).toBe("https://api.resend.com/emails");
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({ from: "radar@example.com", to: ["a@example.com"] });
    const failing = (async () => new Response("bad", { status: 422 })) as unknown as typeof fetch;
    await expect(createEmailSender(env({ RESEND_API_KEY: "k", EMAIL_FROM: "x@example.com" }), failing)({ to: "a@example.com", subject: "S", text: "T" })).rejects.toThrow("422");
  });
});

describe("sign-in turned off (LOGIN_DISABLED)", () => {
  it("is off only when LOGIN_DISABLED is exactly true", () => {
    expect(loginDisabled(env({}))).toBe(false);
    expect(loginDisabled(env({ LOGIN_DISABLED: "1" }))).toBe(false);
    expect(loginDisabled(env({ LOGIN_DISABLED: "true" }))).toBe(true);
  });

  it("still requires a valid session when sign-in is on", async () => {
    const db = await testDb();
    expect(await resolveUser(db, undefined, env({}))).toBeNull();
  });

  it("uses the first ADMIN_EMAILS account for every visitor", async () => {
    const db = await testDb();
    await registerUser(db, { email: "boss@example.com", name: "Boss", password: PW }, env({ ADMIN_EMAILS: "boss@example.com" }));
    const u = await resolveUser(db, undefined, env({ LOGIN_DISABLED: "true", ADMIN_EMAILS: "Boss@example.com, other@example.com" }));
    expect(u?.email).toBe("boss@example.com");
    expect(u?.role).toBe("admin");
  });

  it("creates one passwordless shared administrator when no account exists", async () => {
    const db = await testDb();
    const e = env({ LOGIN_DISABLED: "true" });
    const a = await resolveUser(db, "ignored", e);
    const b = await resolveUser(db, null, e);
    expect(a?.role).toBe("admin");
    expect(b?.id).toBe(a?.id);
    const rows = (await db.query<{ password_hash: string | null }>("select password_hash from users")).rows;
    expect(rows).toEqual([{ password_hash: null }]);
    await expectAuthError(authenticate(db, a!.email, ""), 401);
  });
});
