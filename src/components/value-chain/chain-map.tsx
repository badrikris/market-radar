import { ArrowDown, ArrowUp } from "lucide-react";
import type { VcSegment } from "@/lib/value-chain/queries";
import { formatUsdRange, segmentAnchor, sizeQualifier } from "@/lib/value-chain/format";
import { cn } from "@/lib/utils";

/** Overview of the adjacency map: the value chain runs top (authors) to bottom (readers and AI); adjacencies sit either side of the core. */

function Cell({ s, core, shared }: { s: VcSegment; core?: boolean; shared?: boolean }) {
  const size = s.headline ? formatUsdRange(s.headline.low_usd, s.headline.high_usd) : null;
  const qualifier = s.headline ? sizeQualifier(s.headline) : null;
  // Adjacency sizes are end markets or whole markets, so they are shown lighter than services estimates.
  const context = s.kind === "adjacency" || (s.headline && s.headline.measure !== "services_spend");
  return (
    <a
      href={`#${encodeURIComponent(segmentAnchor(s.code))}`}
      className={cn(
        "block rounded-md border px-3 py-2 text-left hover:border-brand focus-visible:border-brand",
        core ? "border-brand bg-brand-50 dark:bg-brand/10" : "border-border bg-surface",
        !s.foothold && !core && "border-dashed",
      )}
    >
      <span className="flex items-baseline justify-between gap-2">
        <span className="font-mono text-[11px] font-semibold text-brand-700 dark:text-brand">{s.code}</span>
        <span className={cn("text-right text-xs tabular-nums", context ? "font-normal text-muted" : "font-semibold")}>
          {size ?? <span className="font-normal text-muted">Not sized</span>}
          {qualifier ? <span className="font-normal text-muted"> {qualifier}</span> : null}
          {size && shared ? <span className="font-normal text-muted" title="One estimate shared with other segments; do not add them together"> · shared</span> : null}
        </span>
      </span>
      <span className="mt-0.5 block text-xs leading-snug">{s.name}</span>
    </a>
  );
}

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

export function ChainMap({ segments }: { segments: VcSegment[] }) {
  const shared = sharedHeadlineCodes(segments);
  const up = segments.filter((s) => s.direction === "upstream").sort((a, b) => b.steps_from_core - a.steps_from_core);
  const core = segments.filter((s) => s.direction === "core");
  const down = segments.filter((s) => s.direction === "downstream").sort((a, b) => a.steps_from_core - b.steps_from_core || a.code.localeCompare(b.code));
  const left = segments.filter((s) => s.direction === "adjacent_publishing").sort((a, b) => b.steps_from_core - a.steps_from_core || b.code.localeCompare(a.code));
  const right = segments.filter((s) => s.direction === "new_industry").sort((a, b) => a.steps_from_core - b.steps_from_core || a.code.localeCompare(b.code));

  return (
    <nav aria-label="Value chain map" className="rounded-lg border border-border bg-surface-2 p-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1fr)] lg:items-center">
        <div className="order-2 space-y-2 lg:order-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Adjacent publishing segments</p>
          {left.map((s) => <Cell key={s.code} s={s} shared={shared.has(s.code)} />)}
        </div>
        <div className="order-1 space-y-2 lg:order-2">
          <p className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-muted"><ArrowUp className="size-3.5" aria-hidden /> Upstream, towards authors</p>
          {up.map((s) => <Cell key={s.code} s={s} shared={shared.has(s.code)} />)}
          {core.map((s) => <Cell key={s.code} s={s} core shared={shared.has(s.code)} />)}
          {down.map((s) => <Cell key={s.code} s={s} shared={shared.has(s.code)} />)}
          <p className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-muted"><ArrowDown className="size-3.5" aria-hidden /> Downstream, towards readers and AI</p>
        </div>
        <div className="order-3 space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">New industries</p>
          {right.map((s) => <Cell key={s.code} s={s} shared={shared.has(s.code)} />)}
        </div>
      </div>
      <p className="mt-3 text-xs text-muted">Solid border: TNQ already has a foothold. Dashed: new for TNQ. Bold sizes are services markets (est. = TNQ working estimate). Grey sizes on the sides are end markets or whole markets, often US only, so they are not TNQ&apos;s addressable spend and are not comparable with the value chain. Do not add figures marked shared.</p>
    </nav>
  );
}
