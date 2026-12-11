"use client";
import { useEffect, useRef } from "react";
import { Loader2 } from "lucide-react";
import { SignalCard, type CardContext, type CardHandlers } from "./signal-card";
import type { FeedCard } from "./client";

/** Featured cards are limited to at most one in any run of eight. */
export function featuredIds(items: FeedCard[], compact: boolean): Set<string> {
  const out = new Set<string>();
  if (compact) return out;
  let last = -Infinity;
  items.forEach((c, i) => {
    if (c.isFeatured && i - last >= 8) {
      out.add(c.id);
      last = i;
    }
  });
  return out;
}

export function CardList({ items, compact, context, handlers, themeLabels }: { items: FeedCard[]; compact: boolean; context: CardContext; handlers: CardHandlers; themeLabels?: Record<string, string> }) {
  const featured = featuredIds(items, compact);
  return (
    <div role="feed" aria-busy={false}>
      {items.map((c) => (
        <div key={c.id} data-card-id={c.id}>
          <SignalCard card={c} variant={compact ? "compact" : featured.has(c.id) ? "featured" : "standard"} context={context} handlers={handlers} themeLabels={themeLabels} />
        </div>
      ))}
    </div>
  );
}

/** Infinite-scroll sentinel: calls onVisible when it scrolls into view (with a margin so the next page is ready in time). */
export function LoadMore({ onVisible, loading, enabled }: { onVisible: () => void; loading: boolean; enabled: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onVisible);
  cb.current = onVisible;
  useEffect(() => {
    if (!enabled || !ref.current) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && cb.current(), { rootMargin: "600px 0px" });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [enabled]);
  return (
    <div ref={ref} className="flex h-16 items-center justify-center text-sm text-muted" aria-live="polite">
      {loading ? <><Loader2 className="mr-2 size-4 animate-spin" /> Loading more signals…</> : null}
    </div>
  );
}

export function CardSkeletons({ n = 4 }: { n?: number }) {
  return (
    <div aria-hidden>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex gap-4 border-b border-border py-5">
          <div className="flex-1 space-y-2.5">
            <div className="h-3 w-40 animate-pulse rounded bg-border/60" />
            <div className="h-5 w-11/12 animate-pulse rounded bg-border/60" />
            <div className="h-3 w-full animate-pulse rounded bg-border/50" />
            <div className="h-3 w-4/5 animate-pulse rounded bg-border/50" />
          </div>
          <div className="aspect-[4/3] w-28 shrink-0 animate-pulse rounded-md bg-border/50 sm:w-44" />
        </div>
      ))}
    </div>
  );
}
