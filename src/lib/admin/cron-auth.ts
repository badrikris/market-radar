import { createHash, timingSafeEqual } from "node:crypto";

/** Constant-time comparison of an `Authorization: Bearer <secret>` header against a secret. */
export function bearerMatches(header: string | null | undefined, secret: string): boolean {
  if (!secret) return false;
  const m = /^Bearer\s+(.+)$/i.exec(header?.trim() ?? "");
  const given = m ? m[1].trim() : "";
  // Hash both sides so the comparison takes the same time whatever the lengths.
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b) && given.length > 0;
}
