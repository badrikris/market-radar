import type { RunContext } from "./context";
import { safeExternalHref } from "@/lib/security/url-safety";

export interface LinkCheckResult {
  checked: number;
  ok: number;
  broken: { url: string; status: number; error: string | null; usedBy: string[] }[];
  skipped: number;
}

/**
 * Deterministic, no-AI "Resources" run piece: opens every market-sizing source link and every key-player
 * source link once (through the run's safe fetcher, which honours robots.txt) and reports the ones that fail.
 * It changes no data; broken links are logged and returned in the step output.
 */
export async function runLinkCheckPiece(ctx: RunContext): Promise<LinkCheckResult> {
  const rows = await ctx.db.query<{ url: string; used_by: string }>(
    `select s.url, s.segment_code || ' source: ' || s.title as used_by
       from market_size_sources s
       left join market_size_estimates e on e.id = s.estimate_id
      where s.url is not null and s.url <> '' and coalesce(e.review_status, 'accepted') not in ('proposed', 'rejected')
     union all
     select p.source_url, p.segment_code || ' player: ' || p.name
       from value_chain_players p
      where p.source_url is not null and p.source_url <> ''`,
  );
  const byUrl = new Map<string, string[]>();
  let skipped = 0;
  for (const r of rows.rows) {
    const href = safeExternalHref(r.url);
    if (!href) { skipped++; continue; }
    byUrl.set(href, [...(byUrl.get(href) ?? []), r.used_by]);
  }
  const result: LinkCheckResult = { checked: 0, ok: 0, broken: [], skipped };
  const total = byUrl.size;
  for (const [url, usedBy] of byUrl) {
    if (!ctx.timeLeft()) { ctx.stats.stagesSkipped.push(`Resources link check (stopped at ${result.checked} of ${total}: run timeout)`); break; }
    ctx.progress("market_sizing", "Checking source links", result.checked, total);
    let r = await ctx.fetch(url, { method: "HEAD", retries: 0, timeoutMs: 10000 });
    // Many sites refuse HEAD; try a small GET before calling a link broken.
    if (!r.ok) r = await ctx.fetch(url, { retries: 0, timeoutMs: 15000, maxBytes: 200_000 });
    result.checked++;
    if (r.ok) { result.ok++; continue; }
    result.broken.push({ url, status: r.status, error: r.error ?? null, usedBy });
    await ctx.log("warn", "market_sizing", `Link failed (${r.status || r.error || "no response"}): ${url}`, { usedBy });
    await ctx.heartbeat();
  }
  await ctx.log("info", "market_sizing", `Checked ${result.checked} links: ${result.ok} ok, ${result.broken.length} failed, ${skipped} unsafe or invalid`);
  return result;
}
