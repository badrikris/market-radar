/** Client-safe helpers for scoring weight groups (no Node imports). */

export const WEIGHT_TOLERANCE = 0.02;

export function weightSum(w: Record<string, number>): number {
  return Object.values(w).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
}

/** Scales weights so they sum to 1 (rounded to 3 decimals). */
export function normaliseWeights<T extends Record<string, number>>(w: T): T {
  const s = weightSum(w);
  if (s <= 0) return w;
  return Object.fromEntries(Object.entries(w).map(([k, v]) => [k, Math.round((v / s) * 1000) / 1000])) as T;
}
