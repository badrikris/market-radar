import { body, HttpError, route } from "@/lib/api";
import { requestPasswordReset } from "@/lib/auth/reset";
import { ForgotPasswordInput } from "@/lib/admin/validation";
import { appBaseUrl, createEmailSender, emailMissingSettings } from "@/lib/email/send";
import { loginDisabled } from "@/lib/auth/users";

export const dynamic = "force-dynamic";

export const POST = route(async ({ req, db }) => {
  if (loginDisabled()) throw new HttpError(404, "Sign-in is turned off on this site.");
  const input = await body(req, ForgotPasswordInput);
  const missing = emailMissingSettings();
  if (missing.length) throw new HttpError(503, `Password reset by email is not set up. An administrator needs to set ${missing.join(", ")}.`);
  try {
    await requestPasswordReset(db, input.email, { send: createEmailSender(), baseUrl: appBaseUrl()! });
  } catch (e) {
    // Log the provider error on the server; the response stays the same so it does not reveal whether the account exists.
    console.error("[auth] password reset email failed:", e instanceof Error ? e.message : e);
  }
  return { ok: true };
}, { public: true });
