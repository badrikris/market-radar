/**
 * Transactional email through Resend's HTTP API (https://resend.com/docs/api-reference/emails/send-email).
 * The endpoint is fixed; no user-supplied URL is fetched. Keys come only from process.env.
 */

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export type SendEmail = (msg: EmailMessage) => Promise<void>;

/** Names of the settings that are missing for email to work (empty when configured). */
export function emailMissingSettings(env: NodeJS.ProcessEnv = process.env): string[] {
  const missing: string[] = [];
  if (!env.RESEND_API_KEY) missing.push("RESEND_API_KEY");
  if (!env.EMAIL_FROM) missing.push("EMAIL_FROM");
  if (!appBaseUrl(env)) missing.push("APP_URL");
  return missing;
}

/** Public base URL used in emailed links. Never taken from request headers (host header injection). */
export function appBaseUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.APP_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.origin;
  } catch {
    return null;
  }
}

export function createEmailSender(env: NodeJS.ProcessEnv = process.env, fetchFn: typeof fetch = fetch): SendEmail {
  return async (msg) => {
    const missing = emailMissingSettings(env).filter((s) => s !== "APP_URL");
    if (missing.length) throw new Error(`Email is not configured: set ${missing.join(", ")}`);
    const r = await fetchFn("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [msg.to], subject: msg.subject, text: msg.text }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) throw new Error(`Email provider returned ${r.status}: ${(await r.text().catch(() => "")).slice(0, 200)}`);
  };
}
