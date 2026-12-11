import { route } from "@/lib/api";
import { IMAGE_HEADERS, proxyImage } from "@/lib/feed/image-proxy";

export const dynamic = "force-dynamic";

/** GET /api/img?u=<url> — authenticated, SSRF-safe image proxy. Any failure is a 404 so the client shows its designed fallback. */
export const GET = route(async ({ req }) => {
  const u = req.nextUrl.searchParams.get("u");
  const notFound = () => new Response(null, { status: 404, headers: { "cache-control": "private, max-age=600", "x-content-type-options": "nosniff" } });
  if (!u || u.length > 2048) return notFound();
  const r = await proxyImage(u);
  if (!r.ok) return notFound();
  return new Response(r.body as BodyInit, { status: 200, headers: { ...IMAGE_HEADERS, "content-type": r.contentType, "content-length": String(r.body.byteLength) } });
});
