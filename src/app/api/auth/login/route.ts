import { NextResponse } from "next/server";
import { body, HttpError, route } from "@/lib/api";
import { authenticate, createSession, loginDisabled } from "@/lib/auth/users";
import { LoginInput } from "@/lib/admin/validation";
import { clientIp, setSessionCookie } from "@/lib/admin/session-cookie";

export const dynamic = "force-dynamic";

export const POST = route(async ({ req, db }) => {
  if (loginDisabled()) throw new HttpError(404, "Sign-in is turned off on this site.");
  const input = await body(req, LoginInput);
  const user = await authenticate(db, input.email, input.password, clientIp(req.headers));
  const { token, expires } = await createSession(db, user.id, req.headers.get("user-agent"));
  return setSessionCookie(NextResponse.json({ user: { id: user.id, email: user.email, name: user.name, role: user.role } }), token, expires);
}, { public: true });
