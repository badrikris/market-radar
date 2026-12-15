import { NextResponse } from "next/server";
import { body, HttpError, route } from "@/lib/api";
import { createSession, registerUser, loginDisabled } from "@/lib/auth/users";
import { RegisterInput } from "@/lib/admin/validation";
import { setSessionCookie } from "@/lib/admin/session-cookie";

export const dynamic = "force-dynamic";

export const POST = route(async ({ req, db }) => {
  if (loginDisabled()) throw new HttpError(404, "Sign-in is turned off on this site.");
  const input = await body(req, RegisterInput);
  const user = await registerUser(db, input);
  const { token, expires } = await createSession(db, user.id, req.headers.get("user-agent"));
  return setSessionCookie(NextResponse.json({ user: { id: user.id, email: user.email, name: user.name, role: user.role } }, { status: 201 }), token, expires);
}, { public: true });
