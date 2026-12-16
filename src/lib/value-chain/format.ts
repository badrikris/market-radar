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
  press: "Press report",
};

export const SOURCE_TYPE_LABEL: Record<string, string> = {
  market_report: "Market report",
  annual_report: "Annual report",
  academic_study: "Academic study",
  press: "Press",
  company_filing: "Company filing",
  internal_estimate: "TNQ estimate",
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

export const MEASURE_LABEL: Record<string, string> = {
  services_spend: "Services market",
  end_market: "End market",
  company_revenue: "One company's revenue",
  imputed_cost: "Imputed cost, not a market",
  broader_market: "Broader market",
};

/** Short qualifier for the map: "est." for TNQ estimates; geography and measure when the figure is not a global services market. */
export function sizeQualifier(e: { method: string; measure: string; geography: string | null }): string | null {
  const parts: string[] = [];
  if (e.method === "our_est") parts.push("est.");
  if (e.geography && e.geography !== "Global") parts.push(e.geography);
  if (e.measure === "end_market") parts.push("end market");
  if (e.measure === "broader_market") parts.push("whole market");
  return parts.length ? parts.join(" · ") : null;
}

/** Paid market report summaries carry a visible low-reliability flag. */
export const isLowReliabilityReport = (sources: { source_type: string }[]) => sources.some((s) => s.source_type === "market_report");

/** "24 Aug 2026" from an ISO date (client-safe, UTC). */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00Z`) : new Date(iso);
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(d);
}

export const PLAYER_SELECTION_RULE =
  "Key players are curated by the product team from the TNQ Adjacency Matrix and public sources: the largest or most cited providers for each piece, current owners shown in brackets. Each links to the page that supports its role. Checked 15 Dec 2026.";
