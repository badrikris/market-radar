import { NextResponse, type NextRequest } from "next/server";

/** Cheap gate: pages require a session cookie. Real validation happens server-side on every request. */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/login") || pathname.startsWith("/api/") || pathname.startsWith("/_next") || pathname === "/favicon.ico" || pathname.startsWith("/brand")) return NextResponse.next();
  // LOGIN_DISABLED=true: no sign-in; the server uses one shared account (src/lib/auth/users.ts).
  if (process.env.LOGIN_DISABLED === "true") return NextResponse.next();
  if (!req.cookies.get("mr_session")) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = pathname !== "/" ? `?next=${encodeURIComponent(pathname)}` : "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/static|_next/image).*)"] };
