/** Client-safe formatting for market sizes. */

function trim(x: number) {
  const d = x >= 100 ? 0 : x >= 10 ? 1 : 2;
  const s = x.toFixed(d);
  return s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s;
}

function compact(n: number): { v: string; unit: "B" | "M" | "K" | "" } {
  if (n >= 1e9) return { v: trim(n / 1e9), unit: "B" };
  if (n >= 1e6) return { v: trim(n / 1e6), unit: "M" };
  if (n >= 1e3) return { v: trim(n / 1e3), unit: "K" };
  return { v: String(Math.round(n)), unit: "" };
}

/** "$1B", "$2.3–3B", "$350M–$1.75B"; null when there is no figure. */
export function formatUsdRange(low: number | null, high: number | null): string | null {
  const lo = low ?? high;
  const hi = high ?? low;
  if (lo === null || hi === null) return null;
  const a = compact(lo);
  const b = compact(hi);
  if (lo === hi) return `$${a.v}${a.unit}`;
  if (a.unit === b.unit) return `$${a.v}–${b.v}${b.unit}`;
  return `$${a.v}${a.unit}–$${b.v}${b.unit}`;
}

export const METHOD_LABEL: Record<string, string> = {
  report_est: "Third-party report",
  our_est: "TNQ working estimate",
  top_down: "Top-down estimate",
  bottom_up: "Bottom-up estimate",
  academic: "Academic study",
  filing: "Company filing",
};

export const SOURCE_TYPE_LABEL: Record<string, string> = {
  market_report: "Market report",
  annual_report: "Annual report",
  academic_study: "Academic study",
  press: "Press",
  company_filing: "Company filing",
  internal_estimate: "Internal estimate",
  industry_body: "Industry body",
  company_website: "Company website",
};

export const DIRECTION_LABEL: Record<string, string> = {
  core: "Core",
  upstream: "Upstream, towards authors",
  downstream: "Downstream, towards readers and AI",
  adjacent_publishing: "Adjacent publishing segment",
  new_industry: "New industry",
};

export const segmentAnchor = (code: string) => `seg-${code}`;

/** A figure is stale when its year is more than three years before the current year. */
export function isStale(year: number | null, now = new Date()) {
  return year !== null && now.getFullYear() - year > 3;
}
