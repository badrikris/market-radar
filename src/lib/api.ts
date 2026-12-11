import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import type { Db } from "@/lib/db/types";
import { AuthError, SESSION_COOKIE, userForToken, type SessionUser } from "@/lib/auth/users";

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

interface Ctx<P> {
  req: NextRequest;
  db: Db;
  user: SessionUser;
  params: P;
}

/** Same-origin check for state-changing requests (CSRF defence alongside SameSite=Lax cookies). */
function assertSameOrigin(req: NextRequest) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin) throw new HttpError(403, "Missing Origin header");
  if (new URL(origin).host !== host) throw new HttpError(403, "Cross-origin request rejected");
}

export function route<P = Record<string, string>>(fn: (c: Ctx<P>) => Promise<unknown>, opts: { admin?: boolean; public?: boolean } = {}) {
  return async (req: NextRequest, context: { params: Promise<P> }) => {
    try {
      assertSameOrigin(req);
      const db = await getDb();
      const user = await userForToken(db, (await cookies()).get(SESSION_COOKIE)?.value);
      if (!user && !opts.public) throw new HttpError(401, "Sign in required");
      if (opts.admin && user?.role !== "admin") throw new HttpError(403, "Administrator access required");
      const out = await fn({ req, db, user: user as SessionUser, params: ((await context?.params) ?? {}) as P });
      return out instanceof Response ? out : NextResponse.json(out ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError || e instanceof AuthError) return NextResponse.json({ error: e.message }, { status: e.status });
      if (e instanceof z.ZodError) return NextResponse.json({ error: "Invalid request", issues: e.issues.slice(0, 5) }, { status: 400 });
      console.error("[api]", e);
      return NextResponse.json({ error: "Internal error" }, { status: 500 });
    }
  };
}

export async function body<T>(req: NextRequest, schema: z.ZodType<T>): Promise<T> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }
  return schema.parse(json);
}
