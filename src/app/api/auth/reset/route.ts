import { NextResponse } from "next/server";
import { body, route } from "@/lib/api";
import { completePasswordReset } from "@/lib/auth/reset";
import { ResetPasswordInput } from "@/lib/admin/validation";
import { clearSessionCookie } from "@/lib/admin/session-cookie";

export const dynamic = "force-dynamic";

export const POST = route(async ({ req, db }) => {
  const input = await body(req, ResetPasswordInput);
  await completePasswordReset(db, input.token, input.password);
  return clearSessionCookie(NextResponse.json({ ok: true }));
}, { public: true });
