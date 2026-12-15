import { NextResponse } from "next/server";
import { body, HttpError, route } from "@/lib/api";
import { completePasswordReset } from "@/lib/auth/reset";
import { ResetPasswordInput } from "@/lib/admin/validation";
import { clearSessionCookie } from "@/lib/admin/session-cookie";
import { loginDisabled } from "@/lib/auth/users";

export const dynamic = "force-dynamic";

export const POST = route(async ({ req, db }) => {
  if (loginDisabled()) throw new HttpError(404, "Sign-in is turned off on this site.");
  const input = await body(req, ResetPasswordInput);
  await completePasswordReset(db, input.token, input.password);
  return clearSessionCookie(NextResponse.json({ ok: true }));
}, { public: true });
