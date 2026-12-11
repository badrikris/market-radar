"use client";
import { useState } from "react";
import {
  Ban, Bookmark, BookmarkCheck, Building2, Check, ChevronDown, ChevronUp, Compass, ExternalLink, Lightbulb, Link2, MoreHorizontal, RefreshCw, RotateCcw,
  Sparkles, Tag, ThumbsDown, ThumbsUp, XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { SIGNAL_CATEGORIES } from "@/lib/config/taxonomy";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dropdown, DropdownContent, DropdownItem, DropdownSeparator, DropdownTrigger } from "@/components/ui/dropdown";
import { Tip } from "@/components/ui/tooltip";
import { cn, humanise, timeAgo } from "@/lib/utils";
import { safeHref, type FeedCard } from "./client";
import { Favicon, Thumbnail } from "./thumbnail";
import { ExpandedIntelligence } from "./expanded-intelligence";

export type CardVariant = "standard" | "featured" | "compact";
export type CardContext = "feed" | "saved" | "archive" | "search" | "catch_up";

export interface CardHandlers {
  onOpen: (card: FeedCard, url: string) => void;
  onSave: (card: FeedCard) => void;
  onMarkRead: (card: FeedCard) => void;
  onDismiss: (card: FeedCard) => void;
  onFeedback: (card: FeedCard, feedback: "more" | "less") => void;
  onFollow: (kind: "organisation" | "theme", value: string, label: string) => void;
  onBlockSource: (card: FeedCard) => void;
  onThinkFurther: (card: FeedCard) => void;
  onExplore: (card: FeedCard) => void;
  onRestore?: (card: FeedCard) => void;
  onExpand?: (card: FeedCard) => void;
}

export const categoryLabel = (c: string) => (SIGNAL_CATEGORIES as Record<string, { label: string }>)[c]?.label ?? humanise(c);

export function SignalCard({ card, variant = "standard", context = "feed", handlers, themeLabels }: {
  card: FeedCard; variant?: CardVariant; context?: CardContext; handlers: CardHandlers; themeLabels?: Record<string, string>;
}) {
  const [expanded, setExpanded] = useState(false);
  const href = safeHref(card.sourceUrl);
  const unread = card.readingStatus === "unread" && !card.archived;
  const when = card.publishedAt ?? card.discoveredAt;
  const label = card.organisations[0] ?? card.sourceName;
  const themeName = (t: string) => themeLabels?.[t] ?? humanise(t);
  const compact = variant === "compact";
  const headingId = `sig-${card.id}`;

  const openLink = (children: React.ReactNode, className?: string, extra?: React.AnchorHTMLAttributes<HTMLAnchorElement>) =>
    href ? (
      <a href={href} target="_blank" rel="noopener noreferrer" onClick={() => handlers.onOpen(card, href)} onAuxClick={(e) => e.button === 1 && handlers.onOpen(card, href)} className={className} {...extra}>
        {children}
      </a>
    ) : (
      <span className={className}>{children}</span>
    );

  const meta = (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
      {unread ? <span className="size-1.5 shrink-0 rounded-full bg-brand" aria-label="Unread" role="img" /> : null}
      <Favicon url={card.sourceFavicon} name={card.sourceName} />
      <span className="max-w-[14rem] truncate font-medium text-fg/80">{card.sourceName}</span>
      <span aria-hidden>·</span>
      <time dateTime={when} title={new Date(when).toLocaleString("en-GB")}>{timeAgo(when)}</time>
      <Badge>{categoryLabel(card.category)}</Badge>
      {card.updated ? <Badge variant="brand"><RefreshCw className="size-3" /> Updated</Badge> : null}
      {card.saved ? <span className="sr-only">Saved</span> : null}
    </div>
  );

  const thumb = (ratio: "16/9" | "4/3") =>
    openLink(
      <Thumbnail url={card.thumbnailUrl} alt={card.thumbnailAlt} category={card.category} label={label} ratio={ratio} priority={variant === "featured"} />,
      "block focus-visible:outline-2 focus-visible:outline-brand",
      { "aria-hidden": true, tabIndex: -1 },
    );

  return (
    <article aria-labelledby={headingId} className={cn("group border-b border-border", compact ? "py-3" : "py-5")}>
      {variant === "featured" ? <div className="mb-3">{thumb("16/9")}</div> : null}
      <div className="flex gap-4">
        <div className="min-w-0 flex-1">
          {meta}
          <h3 id={headingId} className={cn("mt-1.5 font-semibold leading-snug tracking-tight text-fg", variant === "featured" ? "text-xl" : compact ? "text-[15px]" : "text-[17px]")}>
            {openLink(card.headline, "rounded-sm hover:text-brand-700 hover:underline decoration-1 underline-offset-2 focus-visible:outline-2 focus-visible:outline-brand dark:hover:text-brand")}
          </h3>
          {card.updated && card.lastMaterialChange ? (
            <p className="mt-1.5 text-sm text-fg/90"><span className="font-medium text-brand-700 dark:text-brand">What’s new: </span>{card.lastMaterialChange}</p>
          ) : null}
          {!compact ? <p className="mt-1.5 line-clamp-3 text-[14px] leading-relaxed text-fg/80">{card.factualSummary}</p> : null}
          {!compact && card.whyItMatters ? (
            <p className="mt-2 line-clamp-2 border-l-2 border-brand/40 pl-2.5 text-[13px] leading-relaxed text-muted">
              <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-brand-700 dark:text-brand"><Sparkles className="size-3" />{card.interpretationSource === "ai" ? "AI interpretation" : "Interpretation"} · Why it matters</span>
              <span className="text-fg/75">{card.whyItMatters}</span>
            </p>
          ) : null}
          {!compact && card.themes.length ? (
            <ul className="mt-2.5 flex flex-wrap gap-1.5" aria-label="Related themes">
              {card.themes.slice(0, 3).map((t) => (
                <li key={t}><span className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[11px] text-muted"><Tag className="size-3" />{themeName(t)}</span></li>
              ))}
            </ul>
          ) : null}
          {card.reason ? (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-muted"><Compass className="size-3.5 shrink-0" aria-hidden /><span>{card.reason}</span></p>
          ) : null}
        </div>
        {variant === "standard" ? <div className="w-28 shrink-0 sm:w-44">{thumb("4/3")}</div> : null}
        {compact ? <div className="w-16 shrink-0">{thumb("4/3")}</div> : null}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1 text-muted">
        <Tip label={card.saved ? "Remove from saved" : "Save"}>
          <Button size="sm" variant="ghost" onClick={() => handlers.onSave(card)} aria-pressed={card.saved} aria-label={card.saved ? "Remove from saved" : "Save"} className={cn(card.saved && "text-brand-700 dark:text-brand")}>
            {card.saved ? <BookmarkCheck /> : <Bookmark />}<span className="hidden sm:inline">{card.saved ? "Saved" : "Save"}</span>
          </Button>
        </Tip>
        {context === "archive" && handlers.onRestore ? (
          <Button size="sm" variant="ghost" onClick={() => handlers.onRestore!(card)}><RotateCcw /> Restore to feed</Button>
        ) : card.readingStatus !== "read" ? (
          <Button size="sm" variant="ghost" onClick={() => handlers.onMarkRead(card)} aria-label="Mark as read"><Check /><span className="hidden sm:inline">Mark as read</span></Button>
        ) : (
          <span className="inline-flex h-8 items-center gap-1 px-2.5 text-xs"><Check className="size-3.5" /> Read</span>
        )}
        {href ? (
          <Button size="sm" variant="ghost" asChild>
            <a href={href} target="_blank" rel="noopener noreferrer" onClick={() => handlers.onOpen(card, href)} aria-label={`Open original at ${card.sourceName} (new tab)`}>
              <ExternalLink /><span className="hidden sm:inline">Open original</span>
            </a>
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={expanded}
          aria-controls={`intel-${card.id}`}
          onClick={() => {
            if (!expanded) handlers.onExpand?.(card);
            setExpanded((v) => !v);
          }}
        >
          {expanded ? <ChevronUp /> : <ChevronDown />}<span className="hidden sm:inline">{expanded ? "Hide intelligence" : "Expand intelligence"}</span><span className="sm:hidden">More</span>
        </Button>
        <Dropdown>
          <DropdownTrigger asChild>
            <Button size="icon" variant="ghost" className="ml-auto" aria-label="More actions"><MoreHorizontal /></Button>
          </DropdownTrigger>
          <DropdownContent>
            <DropdownItem
              onSelect={() => {
                if (href) navigator.clipboard?.writeText(href).then(() => toast.success("Original link copied"), () => toast.error("Could not copy the link"));
              }}
            >
              <Link2 /> Share (copy original link)
            </DropdownItem>
            <DropdownSeparator />
            <DropdownItem onSelect={() => handlers.onFeedback(card, "more")}><ThumbsUp /> More like this</DropdownItem>
            <DropdownItem onSelect={() => handlers.onFeedback(card, "less")}><ThumbsDown /> Less like this</DropdownItem>
            {context !== "archive" ? <DropdownItem onSelect={() => handlers.onDismiss(card)}><XCircle /> Not relevant</DropdownItem> : null}
            <DropdownSeparator />
            {card.organisations[0] ? (
              <DropdownItem onSelect={() => handlers.onFollow("organisation", card.organisations[0], card.organisations[0])}><Building2 /> Follow {card.organisations[0]}</DropdownItem>
            ) : null}
            {card.themes[0] ? <DropdownItem onSelect={() => handlers.onFollow("theme", card.themes[0], themeName(card.themes[0]))}><Tag /> Follow theme: {themeName(card.themes[0])}</DropdownItem> : null}
            <DropdownSeparator />
            <DropdownItem onSelect={() => handlers.onThinkFurther(card)}><Lightbulb /> Think further</DropdownItem>
            <DropdownItem onSelect={() => handlers.onExplore(card)}><Compass /> Explore opportunity</DropdownItem>
            <DropdownSeparator />
            <DropdownItem onSelect={() => handlers.onBlockSource(card)} className="text-red-700 dark:text-red-400"><Ban /> Block {card.sourceName}</DropdownItem>
          </DropdownContent>
        </Dropdown>
      </div>

      {expanded ? (
        <div id={`intel-${card.id}`}>
          <ExpandedIntelligence card={card} onOpen={handlers.onOpen} onThinkFurther={() => handlers.onThinkFurther(card)} onExplore={() => handlers.onExplore(card)} />
        </div>
      ) : null}
    </article>
  );
}
