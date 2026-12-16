/** Pure helpers for the value chain block diagram (client-safe). */
import type { VcSegment } from "./queries";

/** Codes whose headline estimate has the same figure and scope as another segment's (for example one bucket for U1-U3). */
export function sharedHeadlineCodes(segments: VcSegment[]): Set<string> {
  const key = (s: VcSegment) => (s.headline ? `${s.headline.low_usd}|${s.headline.high_usd}|${s.headline.scope}` : null);
  const counts = new Map<string, number>();
  for (const s of segments) {
    const k = key(s);
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return new Set(segments.filter((s) => (counts.get(key(s) ?? "") ?? 0) > 1).map((s) => s.code));
}

/** A peer's moves in step order, with the codes each step touched. */
export function peerPath(segments: VcSegment[], company: string) {
  const steps = new Map<number, { step: number; period: string; move: string; codes: string[] }>();
  for (const s of segments) {
    for (const m of s.peer_moves) {
      if (m.company !== company) continue;
      const cur = steps.get(m.step) ?? { step: m.step, period: m.period, move: m.move, codes: [] };
      cur.codes.push(s.code);
      steps.set(m.step, cur);
    }
  }
  return [...steps.values()].sort((a, b) => a.step - b.step);
}
