import { checkUrlSafe, isSafeImageType } from "@/lib/security/url-safety";

/**
 * Server-side image proxy for thumbnails and favicons. Every hop is SSRF-checked, redirects are
 * followed manually, only safe raster types are returned (never SVG), the body is size-capped and
 * its magic bytes must match the declared type. No Referer is sent and hotlink refusals (403) are
 * respected: the caller falls back to the designed placeholder.
 */

export type ProxyResult = { ok: true; body: Uint8Array; contentType: string } | { ok: false; reason: string };

export interface ProxyDeps {
  fetchImpl?: typeof fetch;
  lookup?: (host: string) => Promise<string[]>;
  timeoutMs?: number;
  maxBytes?: number;
}

const UA = process.env.FETCH_USER_AGENT ?? "MarketRadarBot/1.0 (+market intelligence; image preview)";

export async function proxyImage(raw: string, deps: ProxyDeps = {}): Promise<ProxyResult> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const maxBytes = deps.maxBytes ?? 5 * 1024 * 1024;
  const signal = AbortSignal.timeout(deps.timeoutMs ?? 8000);
  let url = raw;
  try {
    for (let hop = 0; hop < 4; hop++) {
      const check = await checkUrlSafe(url, deps.lookup);
      if (!check.ok) return { ok: false, reason: `blocked: ${check.reason}` };
      const res = await fetchImpl(check.url.toString(), {
        method: "GET",
        redirect: "manual",
        signal,
        headers: { "user-agent": UA, accept: "image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9" },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) return { ok: false, reason: "redirect without location" };
        url = new URL(loc, check.url).toString();
        continue;
      }
      if (!res.ok) return { ok: false, reason: res.status === 403 ? "hotlinking refused" : `HTTP ${res.status}` };
      const type = res.headers.get("content-type");
      if (!isSafeImageType(type)) return { ok: false, reason: `unsupported type ${type ?? "none"}` };
      const declared = Number(res.headers.get("content-length") ?? 0);
      if (declared > maxBytes) return { ok: false, reason: "too large" };
      const body = await readCapped(res, maxBytes);
      if (!body) return { ok: false, reason: "too large or empty" };
      const mime = type!.split(";")[0].trim().toLowerCase();
      if (!magicMatches(body, mime)) return { ok: false, reason: "content does not match type" };
      return { ok: true, body, contentType: mime };
    }
    return { ok: false, reason: "too many redirects" };
  } catch (e) {
    return { ok: false, reason: (e as Error).name === "TimeoutError" ? "timeout" : "fetch failed" };
  }
}

async function readCapped(res: Response, maxBytes: number): Promise<Uint8Array | null> {
  if (!res.body) return null;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  if (!total) return null;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

/** Content sniffing so a mislabelled HTML or SVG payload is never served as an image. */
export function magicMatches(b: Uint8Array, mime: string): boolean {
  const ascii = (from: number, len: number) => String.fromCharCode(...b.subarray(from, from + len));
  switch (mime) {
    case "image/jpeg": return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    case "image/png": return b[0] === 0x89 && ascii(1, 3) === "PNG";
    case "image/gif": return ascii(0, 4) === "GIF8";
    case "image/webp": return ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP";
    case "image/avif": return ascii(4, 4) === "ftyp";
    default: return false;
  }
}

/** Response headers for proxied images: cacheable, inert, never sniffed as another type. */
export const IMAGE_HEADERS = {
  "cache-control": "public, max-age=86400",
  "content-security-policy": "default-src 'none'; sandbox",
  "x-content-type-options": "nosniff",
  "cross-origin-resource-policy": "same-origin",
} as const;
