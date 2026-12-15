"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { MousePointerClick } from "lucide-react";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import type { VcSegment } from "@/lib/value-chain/queries";
import { formatUsdRange, MEASURE_LABEL, segmentAnchor, sizeQualifier } from "@/lib/value-chain/format";
import { cn } from "@/lib/utils";
import { SegmentDetail } from "./segment-detail";
import { peerPath, sharedHeadlineCodes } from "@/lib/value-chain/diagram";

/**
 * The STM value chain drawn as the TNQ Adjacency Matrix draws it: a cross.
 * Vertical: the scholarly value chain, upstream (authors) at the top, downstream (readers, AI) at the bottom.
 * Horizontal: the same capabilities sold to other publishing segments (left) and new industries (right).
 * A lens picks the one thing each block shows. Hover previews a block; click opens its details.
 * #seg-<code> deep links open a block.
 */

// Glass surfaces. Swap for the app-wide `glass` utility once the Glass UI restyle lands.
const GLASS = {
  panel: "rounded-xl border border-white/60 bg-white/55 shadow-sm backdrop-blur-xl dark:border-white/10 dark:bg-white/[0.04]",
  tile: "border-white/60 bg-white/65 backdrop-blur-md dark:border-white/10 dark:bg-white/[0.06]",
};

type Lens = "size" | "fit" | "peers";
const LENSES: { id: Lens; label: string; note: string }[] = [
  { id: "size", label: "Market size", note: "Bold: services market TNQ can sell into. Grey: a wider market, shown for scale only." },
  { id: "fit", label: "TNQ fit", note: "Green: TNQ already works here. Darker blocks are a better bet (closer to the core and a better fit)." },
  { id: "peers", label: "Peer moves", note: "How a peer moved across the map, step by step. Source: TNQ Adjacency Matrix." },
];

const fitTone = (p: number | null) =>
  p === null ? "" : p >= 12 ? "bg-brand/30 dark:bg-brand/35" : p >= 6 ? "bg-brand/15 dark:bg-brand/20" : "";

interface TileProps {
  s: VcSegment;
  lens: Lens;
  shared: boolean;
  selected: boolean;
  peerSteps: number[] | null;
  onOpen: (code: string) => void;
  onHover: (code: string | null) => void;
  style: React.CSSProperties;
}

function Tile({ s, lens, shared, selected, peerSteps, onOpen, onHover, style }: TileProps) {
  const size = s.headline ? formatUsdRange(s.headline.low_usd, s.headline.high_usd) : null;
  const qualifier = s.headline ? sizeQualifier(s.headline) : null;
  const context = s.kind === "adjacency" || (s.headline && s.headline.measure !== "services_spend");
  const core = s.direction === "core";
  const onPath = !!peerSteps && peerSteps.length > 0;

  let value: React.ReactNode;
  if (lens === "size") {
    value = (
      <>
        {size ? <span className={context ? "text-muted" : "font-semibold"}>{size}</span> : <span className="text-muted">Not sized</span>}
        {qualifier || (size && shared) ? (
          <span className="block text-[11px] text-muted">{[qualifier, size && shared ? "shared" : null].filter(Boolean).join(" · ")}</span>
        ) : null}
      </>
    );
  } else if (lens === "fit") {
    value = (
      <span className={cn("inline-flex items-center gap-1", s.foothold ? "font-semibold text-emerald-700 dark:text-emerald-400" : "text-muted")}>
        <span className={cn("size-2 rounded-full", s.foothold ? "bg-emerald-600" : "border border-current")} aria-hidden />
        {s.foothold ? "Foothold" : "New"}
        <span className="font-normal text-muted">· {s.priority_score ?? "–"}</span>
      </span>
    );
  } else {
    value = onPath ? <span className="font-semibold text-brand-700 dark:text-brand">Step {peerSteps!.join(", ")}</span> : <span className="text-muted">–</span>;
  }

  return (
    <button
      type="button"
      id={segmentAnchor(s.code)}
      title={s.name}
      style={style}
      onClick={() => onOpen(s.code)}
      onMouseEnter={() => onHover(s.code)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(s.code)}
      onBlur={() => onHover(null)}
      aria-haspopup="dialog"
      aria-label={`${s.code} ${s.name}. Open details`}
      className={cn(
        "relative z-10 flex min-h-[84px] min-w-0 flex-col rounded-lg border p-2.5 text-left shadow-sm transition-[opacity,box-shadow,border-color] duration-150 hover:border-brand hover:shadow-md focus-visible:border-brand",
        GLASS.tile,
        core && "border-2 border-brand bg-brand-50/80 dark:border-brand dark:bg-brand/15",
        lens === "fit" && !core && fitTone(s.priority_score),
        lens === "fit" && s.foothold && "ring-1 ring-emerald-500/60",
        lens === "peers" && onPath && "border-brand",
        lens === "peers" && !onPath && "opacity-35",
        selected && "ring-2 ring-brand",
      )}
    >
      <span className="font-mono text-[11px] font-semibold text-brand-700 dark:text-brand">{s.code}</span>
      <span className="mt-0.5 line-clamp-2 text-xs font-medium leading-snug">{s.name}</span>
      <span className="mt-auto pt-1.5 text-xs tabular-nums">{value}</span>
    </button>
  );
}

function Preview({ s }: { s: VcSegment | undefined }) {
  if (!s) {
    return (
      <p className="flex items-start gap-2 text-sm text-muted">
        <MousePointerClick className="mt-0.5 size-4 shrink-0" aria-hidden />
        Point at a block for a quick look. Click it for market size, sources, players and peer moves.
      </p>
    );
  }
  const size = s.headline ? formatUsdRange(s.headline.low_usd, s.headline.high_usd) : null;
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold">
        <span className="mr-1.5 font-mono text-xs text-brand-700 dark:text-brand">{s.code}</span>
        {s.name}
      </p>
      <p className="line-clamp-3 text-sm text-muted">{s.description}</p>
      <p className="text-sm">
        <span className="font-semibold tabular-nums">{size ?? "Not sized"}</span>
        {s.headline ? (
          <span className="text-muted">
            {" "}
            · {s.headline.method === "our_est" ? "TNQ estimate" : MEASURE_LABEL[s.headline.measure]}
            {s.headline.year ? `, ${s.headline.year}` : ""}
          </span>
        ) : null}
      </p>
      <p className="text-sm">
        <span className="text-muted">Players: </span>
        {s.players.slice(0, 3).map((p) => p.name).join(", ") || "None recorded"}
        {s.players.length > 3 ? ` +${s.players.length - 3}` : ""}
      </p>
    </div>
  );
}

function Caption({ children, style, className }: { children: React.ReactNode; style: React.CSSProperties; className?: string }) {
  return (
    <p style={style} className={cn("relative z-10 self-end pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted", className)}>
      {children}
    </p>
  );
}

export function ValueChainDiagram({ segments }: { segments: VcSegment[] }) {
  const shared = useMemo(() => sharedHeadlineCodes(segments), [segments]);
  const byCode = useMemo(() => new Map(segments.map((s) => [s.code, s])), [segments]);
  const companies = useMemo(() => [...new Set(segments.flatMap((s) => s.peer_moves.map((m) => m.company)))].sort(), [segments]);
  const [lens, setLens] = useState<Lens>("size");
  const [company, setCompany] = useState<string>("MPS");
  const [open, setOpen] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);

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

  const path = useMemo(() => peerPath(segments, company), [segments, company]);
  const stepsByCode = useMemo(() => {
    const m = new Map<string, number[]>();
    path.forEach((p, i) => p.codes.forEach((c) => m.set(c, [...(m.get(c) ?? []), i + 1])));
    return m;
  }, [path]);

  const by = (d: VcSegment["direction"]) => segments.filter((s) => s.direction === d);
  const up = by("upstream").sort((a, b) => b.steps_from_core - a.steps_from_core || a.code.localeCompare(b.code));
  const core = by("core");
  const down = by("downstream").sort((a, b) => a.steps_from_core - b.steps_from_core || a.code.localeCompare(b.code));
  // Left reads outwards from the core, so the furthest segment sits at the far left.
  const left = by("adjacent_publishing").sort((a, b) => b.steps_from_core - a.steps_from_core || b.code.localeCompare(a.code));
  const right = by("new_industry").sort((a, b) => a.steps_from_core - b.steps_from_core || a.code.localeCompare(b.code));

  const COLS = left.length + 1 + right.length;
  const CORE_COL = left.length + 1;
  const CORE_ROW = up.length + 3; // row 1: label, rows 2..: upstream, then a caption row
  const LAST_ROW = CORE_ROW + down.length + 1;
  const at = (col: number, row: number, colSpan = 1, rowSpan = 1): React.CSSProperties => ({
    gridColumn: `${col} / span ${colSpan}`,
    gridRow: `${row} / span ${rowSpan}`,
  });

  const tile = (s: VcSegment, style: React.CSSProperties) => (
    <Tile
      key={s.code}
      s={s}
      style={style}
      lens={lens}
      shared={shared.has(s.code)}
      selected={open === s.code}
      peerSteps={lens === "peers" ? (stepsByCode.get(s.code) ?? []) : null}
      onOpen={show}
      onHover={setHover}
    />
  );

  const current = open ? byCode.get(open) : undefined;
  const activeLens = LENSES.find((l) => l.id === lens)!;

  return (
    <>
      <div className={cn(GLASS.panel, "overflow-x-auto p-4")}>
        <div
          className="relative grid min-w-[980px] gap-x-3 gap-y-2"
          style={{ gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))` }}
        >
          {/* The two axes as soft bands behind the tiles */}
          <div aria-hidden style={at(CORE_COL, 2, 1, LAST_ROW - 2)} className="pointer-events-none -mx-1.5 -my-1.5 rounded-xl bg-brand/[0.07] dark:bg-brand/10" />
          <div aria-hidden style={at(1, CORE_ROW, COLS)} className="pointer-events-none -mx-1.5 -my-1.5 rounded-xl bg-brand/[0.07] dark:bg-brand/10" />

          {/* Top-left: what each block shows */}
          <div style={at(1, 1, CORE_COL - 1, CORE_ROW - 2)} className="relative z-10 space-y-3 pr-4">
            <div role="radiogroup" aria-label="What each block shows" className="inline-flex rounded-lg border border-white/60 bg-white/60 p-0.5 dark:border-white/10 dark:bg-white/5">
              {LENSES.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  role="radio"
                  aria-checked={lens === l.id}
                  onClick={() => setLens(l.id)}
                  className={cn("rounded-md px-3 py-1 text-sm", lens === l.id ? "bg-brand text-white" : "text-muted hover:text-fg")}
                >
                  {l.label}
                </button>
              ))}
            </div>
            {lens === "peers" ? (
              <div role="radiogroup" aria-label="Peer" className="flex flex-wrap gap-1">
                {companies.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={company === c}
                    onClick={() => setCompany(c)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs",
                      company === c ? "border-brand bg-brand-50 font-medium text-brand-700 dark:bg-brand/15 dark:text-brand" : "border-border text-muted hover:text-fg",
                    )}
                  >
                    {c}
                  </button>
                ))}
              </div>
            ) : null}
            <p className="max-w-sm text-xs text-muted">{activeLens.note}</p>
          </div>

          {/* Top-right: quick look */}
          <div style={at(CORE_COL + 1, 1, COLS - CORE_COL, CORE_ROW - 2)} className="relative z-10 pl-4" aria-live="polite">
            <div className="ml-auto max-w-md rounded-lg border border-white/60 bg-white/50 p-3 dark:border-white/10 dark:bg-white/[0.04]">
              <Preview s={hover ? byCode.get(hover) : undefined} />
            </div>
          </div>

          {/* Vertical: the scholarly value chain */}
          <Caption style={at(CORE_COL, 1)} className="text-center">↑ Towards authors</Caption>
          {up.map((s, i) => tile(s, at(CORE_COL, 2 + i)))}
          <Caption style={at(1, CORE_ROW - 1, CORE_COL - 1)}>← Other publishing segments</Caption>
          <Caption style={at(CORE_COL + 1, CORE_ROW - 1, COLS - CORE_COL)} className="text-right">New industries →</Caption>

          {/* Horizontal: the same capabilities in other markets */}
          {left.map((s, i) => tile(s, at(1 + i, CORE_ROW)))}
          {core.map((s) => tile(s, at(CORE_COL, CORE_ROW)))}
          {right.map((s, i) => tile(s, at(CORE_COL + 1 + i, CORE_ROW)))}

          {down.map((s, i) => tile(s, at(CORE_COL, CORE_ROW + 1 + i)))}
          <Caption style={at(CORE_COL, LAST_ROW)} className="self-start pt-1 text-center">↓ Towards readers and AI</Caption>

          {/* Bottom-left: the selected peer's path */}
          {lens === "peers" && path.length ? (
            <ol style={at(1, CORE_ROW + 1, CORE_COL - 1, down.length)} className="relative z-10 space-y-1 pr-4 pt-2 text-xs" aria-label={`${company} path`}>
              <li className="text-[11px] font-semibold uppercase tracking-wide text-muted">{company}&apos;s path</li>
              {path.map((p, i) => (
                <li key={p.step} className="flex gap-2">
                  <span className="w-4 shrink-0 text-right font-semibold">{i + 1}</span>
                  <span>
                    <span className="font-mono text-brand-700 dark:text-brand">{p.codes.join(", ")}</span> <span className="text-muted">{p.period}</span>
                  </span>
                </li>
              ))}
            </ol>
          ) : null}
        </div>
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
