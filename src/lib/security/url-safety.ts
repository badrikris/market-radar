import dns from "node:dns/promises";
import net from "node:net";

/** SSRF protection for every server-side fetch of a remote URL (articles, feeds, images). */

const BLOCKED_HOSTNAMES = new Set(["localhost", "metadata.google.internal", "metadata", "instance-data"]);

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) || // CGNAT
      (a === 169 && b === 254) ||           // link-local, cloud metadata
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === "::" || v === "::1") return true;
    if (v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80")) return true;
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    // WHATWG URL parsing rewrites [::ffff:127.0.0.1] as [::ffff:7f00:1]; decode the hex form too.
    const mappedHex = v.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (mappedHex) {
      const hi = parseInt(mappedHex[1], 16), lo = parseInt(mappedHex[2], 16);
      return isPrivateIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return false;
  }
  return true;
}

export type UrlCheck = { ok: true; url: URL } | { ok: false; reason: string };

/** Static checks that need no DNS. Use for validating URLs before storing or rendering them. */
export function checkUrlSyntax(raw: string): UrlCheck {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "invalid URL" };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, reason: `protocol ${url.protocol} not allowed` };
  if (url.username || url.password) return { ok: false, reason: "credentials in URL" };
  if (url.port && !["80", "443", "8080", "8443"].includes(url.port)) return { ok: false, reason: `port ${url.port} not allowed` };
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) {
    return { ok: false, reason: "internal hostname" };
  }
  if (net.isIP(host) && isPrivateIp(host)) return { ok: false, reason: "private IP address" };
  if (!net.isIP(host) && !host.includes(".")) return { ok: false, reason: "single-label hostname" };
  return { ok: true, url };
}

/** Full check including DNS resolution, so a public name that resolves to a private address is rejected. */
export async function checkUrlSafe(raw: string, lookup: (h: string) => Promise<string[]> = defaultLookup): Promise<UrlCheck> {
  const s = checkUrlSyntax(raw);
  if (!s.ok) return s;
  const host = s.url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) return s;
  let addrs: string[];
  try {
    addrs = await lookup(host);
  } catch {
    return { ok: false, reason: "DNS lookup failed" };
  }
  if (addrs.length === 0) return { ok: false, reason: "no DNS records" };
  if (addrs.some(isPrivateIp)) return { ok: false, reason: "resolves to a private address" };
  return s;
}

async function defaultLookup(host: string): Promise<string[]> {
  const r = await dns.lookup(host, { all: true });
  return r.map((a) => a.address);
}

/** Only these image types are rendered. SVG is excluded because it can carry script. */
export const SAFE_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);

export function isSafeImageType(contentType: string | null | undefined): boolean {
  if (!contentType) return false;
  return SAFE_IMAGE_TYPES.has(contentType.split(";")[0].trim().toLowerCase());
}

/** Guards links rendered in the UI (source URLs). */
export function safeExternalHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const c = checkUrlSyntax(raw);
  return c.ok ? c.url.toString() : null;
}
