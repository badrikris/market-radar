import { NextResponse } from "next/server";
import { route } from "@/lib/api";
import { destroySession, SESSION_COOKIE } from "@/lib/auth/users";
import { clearSessionCookie } from "@/lib/admin/session-cookie";

export const dynamic = "force-dynamic";

/** Deletes the session row and the cookie. Public so an expired session can still sign out cleanly. */
export const POST = route(async ({ req, db }) => {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token) await destroySession(db, token);
  return clearSessionCookie(NextResponse.json({ ok: true }));
}, { public: true });
