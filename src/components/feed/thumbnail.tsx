"use client";
import { useState } from "react";
import {
  BookOpenCheck, Banknote, BarChart3, Compass, Cpu, FlaskConical, Gauge, GitMerge, Handshake, Layers, MessageSquareWarning, MessagesSquare, Newspaper, Rocket, Scale, ShieldCheck, Tag, Users,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { imgSrc } from "./client";

export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  funding: Banknote, acquisition: GitMerge, financial: BarChart3, pricing: Tag, product: Rocket, partnership: Handshake, regulation: Scale,
  integrity: ShieldCheck, talent: Users, technology: Cpu, customer_pain: MessageSquareWarning, standards: Layers, research: FlaskConical, community: MessagesSquare,
  open_science: BookOpenCheck, research_assessment: Gauge, product_management: Compass,
};

export const categoryIcon = (c: string) => CATEGORY_ICONS[c] ?? Newspaper;

/** Designed fallback: category icon on a neutral surface with the source or organisation name. Never a stock image. */
export function ThumbFallback({ category, label, className, compact }: { category: string; label: string; className?: string; compact?: boolean }) {
  const Icon = categoryIcon(category);
  return (
    <div className={cn("flex h-full w-full flex-col items-center justify-center gap-1.5 bg-surface-2 px-2 text-center text-muted", className)} aria-hidden>
      <Icon className={cn("text-muted/80", compact ? "size-4" : "size-6")} strokeWidth={1.5} />
      {!compact ? <span className="line-clamp-1 max-w-full text-[11px] font-medium tracking-tight">{label}</span> : null}
    </div>
  );
}

/**
 * Fixed-aspect thumbnail box (prevents layout shift). The image is loaded through the authenticated
 * proxy; any failure swaps in the designed fallback.
 */
export function Thumbnail({ url, alt, category, label, ratio = "4/3", className, compact, priority }: {
  url: string | null; alt: string | null; category: string; label: string; ratio?: "16/9" | "4/3" | "1/1"; className?: string; compact?: boolean; priority?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  return (
    <div className={cn("relative overflow-hidden rounded-md border border-border/70 bg-surface-2", className)} style={{ aspectRatio: ratio }}>
      {url && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imgSrc(url)}
          alt={alt || `Image from ${label}`}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={cn("absolute inset-0 h-full w-full object-cover transition-opacity duration-200", loaded ? "opacity-100" : "opacity-0")}
        />
      ) : (
        <ThumbFallback category={category} label={label} compact={compact} />
      )}
    </div>
  );
}

/** Source favicon through the proxy, falling back to the source's initial. */
export function Favicon({ url, name }: { url: string | null; name: string }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) {
    return (
      <span aria-hidden className="inline-flex size-4 shrink-0 items-center justify-center rounded-sm bg-surface-2 text-[9px] font-semibold uppercase text-muted ring-1 ring-border">
        {name.trim()[0] ?? "·"}
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={imgSrc(url)} alt="" width={16} height={16} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="size-4 shrink-0 rounded-sm" />;
}
