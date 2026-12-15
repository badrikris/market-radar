"use client";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { ChevronRight, CornerLeftDown, MousePointerClick } from "lucide-react";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import type { VcSegment } from "@/lib/value-chain/queries";
import { formatUsdRange, MEASURE_LABEL, segmentAnchor, sizeQualifier } from "@/lib/value-chain/format";
import { cn } from "@/lib/utils";
import { SegmentDetail } from "./segment-detail";
import { peerPath, sharedHeadlineCodes } from "@/lib/value-chain/diagram";

/**
 * Interactive block diagram of the STM value chain. One row runs from authors to readers; the two
 * adjacency branches sit below the core. A lens picks the one thing each block shows (size, TNQ
 * position, priority or a peer's path), hovering previews a block, clicking opens its details.
 * #seg-<code> deep-links open a block.
 */

type Lens = "size" | "position" | "priority" | "peers";
const LENSES: { id: Lens; label: string; hint: string }[] = [
  { id: "size", label: "Market size", hint: "Bold: services market (est. = TNQ estimate). Grey: end market or whole market, not comparable with the value chain." },
  { id: "position", label: "TNQ position", hint: "Where TNQ already has a foothold, and TNQ's right to win (fit, 1–3)." },
  { id: "priority", label: "Priority", hint: "Priority = fit × (5 − steps from core). Darker blocks are closer to the core and a better fit." },
  { id: "peers", label: "Peer moves", hint: "How a peer moved across the map, in order. Source: TNQ Adjacency Matrix, Peer Paths." },
];

const priorityTone = (p: number | null) =>
  p === null ? "" : p >= 12 ? "bg-brand/30 dark:bg-brand/35" : p >= 6 ? "bg-brand/15 dark:bg-brand/20" : p >= 3 ? "bg-brand/5 dark:bg-brand/10" : "";

interface BlockProps {
  s: VcSegment;
  lens: Lens;
  shared: boolean;
  selected: boolean;
  peerSteps: number[] | null;
  onOpen: (code: string) => void;
  onHover: (code: string | null) => void;
}

function Block({ s, lens, shared, selected, peerSteps, onOpen, onHover }: BlockProps) {
  const size = s.headline ? formatUsdRange(s.headline.low_usd, s.headline.high_usd) : null;
  const qualifier = s.headline ? sizeQualifier(s.headline) : null;
  const context = s.kind === "adjacency" || (s.headline && s.headline.measure !== "services_spend");
  const core = s.direction === "core";
  const dim = lens === "peers" && peerSteps !== null && peerSteps.length === 0;

  let value: React.ReactNode;
  if (lens === "size") {
    value = (
      <>
        {size ? <span className={context ? "text-muted" : "font-semibold"}>{size}</span> : <span className="text-muted">Not sized</span>}
        {qualifier || (size && shared) ? <span className="block text-[11px] text-muted">{[qualifier, size && shared ? "shared" : null].filter(Boolean).join(" · ")}</span> : null}
      </>
    );
  } else if (lens === "position") {
    value = (
      <>
        <span className={cn("inline-flex items-center gap-1", s.foothold ? "font-semibold text-emerald-700 dark:text-emerald-400" : "text-muted")}>
          <span className={cn("size-2 rounded-full", s.foothold ? "bg-emerald-600" : "border border-muted")} aria-hidden />
          {s.foothold ? "Foothold" : "New"}
        </span>
        <span className="block text-[11px] text-muted" aria-label={`Fit ${s.fit ?? 0} of 3`}>
          Fit {"●".repeat(s.fit ?? 0)}
          <span className="opacity-40">{"●".repeat(3 - (s.fit ?? 0))}</span>
        </span>
      </>
    );
  } else if (lens === "priority") {
    value = <span className="font-semibold">Priority {s.priority_score ?? "–"}</span>;
  } else {
    value = peerSteps && peerSteps.length ? <span className="font-semibold text-brand-700 dark:text-brand">Step {peerSteps.join(", ")}</span> : <span className="text-muted">–</span>;
  }

  return (
    <button
      type="button"
      id={segmentAnchor(s.code)}
      title={s.name}
      onClick={() => onOpen(s.code)}
      onMouseEnter={() => onHover(s.code)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(s.code)}
      onBlur={() => onHover(null)}
      aria-haspopup="dialog"
      aria-label={`${s.code} ${s.name}. Open details`}
      className={cn(
        "relative flex h-full w-full min-w-0 flex-col rounded-md border bg-surface p-2.5 text-left transition-[opacity,box-shadow,border-color] duration-150 hover:border-brand hover:shadow-sm focus-visible:border-brand",
        core ? "border-2 border-brand" : s.foothold ? "border-border" : "border-dashed border-border",
        lens === "priority" && priorityTone(s.priority_score),
        lens === "position" && s.foothold && "bg-emerald-50 dark:bg-emerald-500/10",
        lens === "size" && core && "bg-brand-50 dark:bg-brand/10",
        lens === "peers" && peerSteps && peerSteps.length > 0 && "border-brand bg-brand-50 dark:bg-brand/10",
        dim && "opacity-35",
        selected && "ring-2 ring-brand",
      )}
    >
      <span className="font-mono text-[11px] font-semibold text-brand-700 dark:text-brand">{s.code}</span>
      <span className="mt-0.5 line-clamp-3 text-xs font-medium leading-snug">{s.name}</span>
      <span className="mt-auto pt-2 text-xs tabular-nums">{value}</span>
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

function Preview({ s }: { s: VcSegment | undefined }) {
  if (!s) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted">
        <MousePointerClick className="size-4" aria-hidden /> Point at a block for a quick look. Click it for market size, sources, players and peer moves.
      </p>
    );
  }
  const size = s.headline ? formatUsdRange(s.headline.low_usd, s.headline.high_usd) : null;
  return (
    <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.4fr)] sm:items-start">
      <div>
        <p className="text-sm font-semibold"><span className="mr-1.5 font-mono text-xs text-brand-700 dark:text-brand">{s.code}</span>{s.name}</p>
        <p className="mt-0.5 text-sm text-muted">{s.description}</p>
      </div>
      <div>
        <p className="text-xs text-muted">Market size</p>
        <p className="text-sm font-semibold tabular-nums">{size ?? "Not sized"}</p>
        {s.headline ? <p className="text-xs text-muted">{s.headline.method === "our_est" ? "TNQ estimate" : MEASURE_LABEL[s.headline.measure]}{s.headline.year ? ` · ${s.headline.year}` : ""}</p> : null}
      </div>
      <div>
        <p className="text-xs text-muted">Key players</p>
        <p className="text-sm">{s.players.slice(0, 3).map((p) => p.name).join(", ") || "None recorded"}{s.players.length > 3 ? ` +${s.players.length - 3}` : ""}</p>
      </div>
    </div>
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
  const up = by("upstream").sort((a, b) => b.steps_from_core - a.steps_from_core);
  const core = by("core");
  const down = by("downstream").sort((a, b) => a.steps_from_core - b.steps_from_core || a.code.localeCompare(b.code));
  const left = by("adjacent_publishing").sort((a, b) => a.steps_from_core - b.steps_from_core);
  const right = by("new_industry").sort((a, b) => a.steps_from_core - b.steps_from_core || a.code.localeCompare(b.code));
  const block = (s: VcSegment) => (
    <Block
      s={s}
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
      <div className="rounded-lg border border-border bg-surface-2">
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
          <div role="radiogroup" aria-label="What each block shows" className="inline-flex rounded-md border border-border bg-surface p-0.5">
            {LENSES.map((l) => (
              <button
                key={l.id}
                type="button"
                role="radio"
                aria-checked={lens === l.id}
                onClick={() => setLens(l.id)}
                className={cn("rounded px-3 py-1 text-sm", lens === l.id ? "bg-brand text-white" : "text-muted hover:text-fg")}
              >
                {l.label}
              </button>
            ))}
          </div>
          {lens === "peers" ? (
            <div role="radiogroup" aria-label="Peer" className="inline-flex gap-1">
              {companies.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={company === c}
                  onClick={() => setCompany(c)}
                  className={cn("rounded-full border px-3 py-1 text-xs", company === c ? "border-brand bg-brand-50 font-medium text-brand-700 dark:bg-brand/15 dark:text-brand" : "border-border text-muted hover:text-fg")}
                >
                  {c}
                </button>
              ))}
            </div>
          ) : null}
          <p className="min-w-[240px] flex-1 text-xs text-muted">{activeLens.hint}</p>
        </div>

        {lens === "peers" && path.length ? (
          <ol className="flex flex-wrap items-center gap-x-1 gap-y-1 border-b border-border px-4 py-2 text-xs" aria-label={`${company} path`}>
            {path.map((p, i) => (
              <li key={p.step} className="inline-flex items-center gap-1">
                {i > 0 ? <ChevronRight className="size-3 text-muted" aria-hidden /> : null}
                <span className="rounded bg-surface px-1.5 py-0.5"><span className="font-semibold">{i + 1}</span> {p.codes.join(", ")} <span className="text-muted">({p.period})</span></span>
              </li>
            ))}
          </ol>
        ) : null}

        <div className="overflow-x-auto px-4 pb-2 pt-4">
          <div className="w-max space-y-5">
            <div className="flex items-stretch gap-0.5">
              <Lane label="Upstream · towards authors" items={up} render={block} />
              <Arrow />
              <Lane label="Core" items={core} render={block} />
              <Arrow />
              <Lane label="Downstream · towards readers and AI" items={down} render={block} />
            </div>
            <div className="flex gap-8 border-t border-dashed border-border pt-4">
              <div>
                <p className="mb-2 flex items-center gap-1 text-xs text-muted"><CornerLeftDown className="size-3.5" aria-hidden /> Same capabilities, other publishers</p>
                <Lane label="Adjacent publishing" items={left} render={block} />
              </div>
              <div>
                <p className="mb-2 flex items-center gap-1 text-xs text-muted"><CornerLeftDown className="size-3.5" aria-hidden /> Same capabilities, new industries</p>
                <Lane label="New industries" items={right} render={block} />
              </div>
            </div>
          </div>
        </div>

        <div className="min-h-[76px] border-t border-border bg-surface px-4 py-3" aria-live="polite">
          <Preview s={hover ? byCode.get(hover) : undefined} />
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
