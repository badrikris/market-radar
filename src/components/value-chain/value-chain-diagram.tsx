"use client";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { ChevronRight, CornerLeftDown } from "lucide-react";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import type { VcSegment } from "@/lib/value-chain/queries";
import { formatUsdRange, segmentAnchor, sizeQualifier } from "@/lib/value-chain/format";
import { cn } from "@/lib/utils";
import { SegmentDetail } from "./segment-detail";

/**
 * Block diagram of the STM value chain: one row from authors to readers, with the two adjacency
 * branches below the core. Clicking a block opens its details in a side panel; #seg-<code> deep-links.
 */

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

function Block({ s, shared, selected, onOpen }: { s: VcSegment; shared: boolean; selected: boolean; onOpen: (code: string) => void }) {
  const size = s.headline ? formatUsdRange(s.headline.low_usd, s.headline.high_usd) : null;
  const qualifier = s.headline ? sizeQualifier(s.headline) : null;
  // End markets and whole markets are shown lighter than services markets, so they are not read as comparable.
  const context = s.kind === "adjacency" || (s.headline && s.headline.measure !== "services_spend");
  const core = s.direction === "core";
  return (
    <button
      type="button"
      id={segmentAnchor(s.code)}
      onClick={() => onOpen(s.code)}
      aria-haspopup="dialog"
      title={s.name}
      aria-label={`${s.code} ${s.name}${size ? `, ${size}${qualifier ? ` ${qualifier}` : ""}` : ", not sized"}. Open details`}
      className={cn(
        "flex h-full w-full min-w-0 flex-col rounded-md border bg-surface p-2.5 text-left hover:border-brand focus-visible:border-brand",
        core ? "border-2 border-brand bg-brand-50 dark:bg-brand/10" : s.foothold ? "border-border" : "border-dashed border-border",
        selected && "ring-2 ring-brand",
      )}
    >
      <span className="font-mono text-[11px] font-semibold text-brand-700 dark:text-brand">{s.code}</span>
      <span className="mt-0.5 line-clamp-3 text-xs font-medium leading-snug">{s.name}</span>
      <span className="mt-auto pt-2 text-xs tabular-nums">
        {size ? <span className={context ? "text-muted" : "font-semibold"}>{size}</span> : <span className="text-muted">Not sized</span>}
        {qualifier || (size && shared) ? (
          <span className="block text-[11px] text-muted">{[qualifier, size && shared ? "shared" : null].filter(Boolean).join(" · ")}</span>
        ) : null}
      </span>
    </button>
  );
}

function Arrow() {
  return <ChevronRight className="size-3.5 shrink-0 self-center text-muted" aria-hidden />;
}

function Lane({ label, items, render }: { label: string; items: VcSegment[]; render: (s: VcSegment) => React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</p>
      <div className="flex items-stretch gap-0.5">
        {items.map((s, i) => (
          <Fragment key={s.code}>
            {i > 0 ? <Arrow /> : null}
            <div className="w-[clamp(92px,7vw,118px)] shrink-0">{render(s)}</div>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

export function ValueChainDiagram({ segments }: { segments: VcSegment[] }) {
  const shared = useMemo(() => sharedHeadlineCodes(segments), [segments]);
  const byCode = useMemo(() => new Map(segments.map((s) => [s.code, s])), [segments]);
  const [open, setOpen] = useState<string | null>(null);

  // Deep links: /value-chain#seg-<code> opens that block (used by the Resources page).
  useEffect(() => {
    const fromHash = () => {
      const h = window.location.hash;
      const code = h.startsWith("#seg-") ? decodeURIComponent(h.slice(5)) : "";
      setOpen(byCode.has(code) ? code : null);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, [byCode]);

  const show = useCallback((code: string | null) => {
    setOpen(code);
    const url = code ? `#${encodeURIComponent(segmentAnchor(code))}` : window.location.pathname + window.location.search;
    window.history.replaceState(null, "", url);
  }, []);

  const by = (d: VcSegment["direction"]) => segments.filter((s) => s.direction === d);
  const up = by("upstream").sort((a, b) => b.steps_from_core - a.steps_from_core);
  const core = by("core");
  const down = by("downstream").sort((a, b) => a.steps_from_core - b.steps_from_core || a.code.localeCompare(b.code));
  const left = by("adjacent_publishing").sort((a, b) => a.steps_from_core - b.steps_from_core);
  const right = by("new_industry").sort((a, b) => a.steps_from_core - b.steps_from_core || a.code.localeCompare(b.code));
  const block = (s: VcSegment) => <Block s={s} shared={shared.has(s.code)} selected={open === s.code} onOpen={show} />;
  const current = open ? byCode.get(open) : undefined;

  return (
    <>
      <div className="rounded-lg border border-border bg-surface-2 p-4">
        <div className="overflow-x-auto pb-2">
          <div className="w-max space-y-6">
            <div className="flex items-stretch gap-0.5">
              <Lane label="Upstream · towards authors" items={up} render={block} />
              <Arrow />
              <Lane label="Core" items={core} render={block} />
              <Arrow />
              <Lane label="Downstream · towards readers and AI" items={down} render={block} />
            </div>

            <div className="flex gap-8 border-t border-dashed border-border pt-4">
              <div>
                <p className="mb-2 flex items-center gap-1 text-xs text-muted"><CornerLeftDown className="size-3.5" aria-hidden /> Core capabilities taken to other publishers</p>
                <Lane label="Adjacent publishing segments" items={left} render={block} />
              </div>
              <div>
                <p className="mb-2 flex items-center gap-1 text-xs text-muted"><CornerLeftDown className="size-3.5" aria-hidden /> Core capabilities taken to new industries</p>
                <Lane label="New industries" items={right} render={block} />
              </div>
            </div>
          </div>
        </div>
        <p className="mt-2 text-xs text-muted">
          Click a block for market size, sources, key players and peer moves. Solid border: TNQ already has a foothold; dashed: new for TNQ.
          Bold sizes are services markets (est. = TNQ working estimate). Grey sizes are end markets or whole markets, often US only, so they are not TNQ&apos;s addressable spend and are not comparable with the value chain. Do not add figures marked shared.
        </p>
      </div>

      <Sheet open={!!current} onOpenChange={(v) => (v ? null : show(null))}>
        {current ? (
          <SheetContent wide title={`${current.code} · ${current.name}`} description={current.description ?? undefined}>
            <SegmentDetail s={current} />
          </SheetContent>
        ) : null}
      </Sheet>
    </>
  );
}
