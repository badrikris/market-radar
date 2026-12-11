/** Only same-site relative paths are allowed as post-login destinations (prevents open redirects). */
export function safeNext(raw: string | null | undefined, fallback = "/feed"): string {
  if (!raw || typeof raw !== "string") return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\") || /[\r\n\t\\]/.test(raw)) return fallback;
  if (raw.startsWith("/login") || raw.startsWith("/api/")) return fallback;
  return raw.slice(0, 500);
}
