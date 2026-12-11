"use client";
import { useEffect, useMemo, useState } from "react";
import { Archive, Bookmark, BookmarkCheck, Check, ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { cn, timeAgo } from "@/lib/utils";
import { api, safeHref, type ArchiveMode, type FeedCard } from "./client";
import { categoryLabel } from "./signal-card";
import { useCardActions } from "./use-card-actions";

type Range = "since_last_visit" | "24h" | "7d" | "significant" | "followed";
const RANGES: { id: Range; label: string }[] = [
  { id: "since_last_visit", label: "Since my last visit" },
  { id: "24h", label: "Last 24 hours" },
  { id: "7d", label: "Last 7 days" },
  { id: "significant", label: "Significant only" },
  { id: "followed", label: "Followed only" },
];

interface Resp { since: string; total: number; groups: { key: string; label: string; items: FeedCard[]; organisations: string[] }[] }

const LOW_PRIORITY_SCORE = 40;
const OLDER_THAN_MS = 2 * 86_400_000;

/** Catch me up: unread developments grouped by theme, with explicit, user-selected bulk archive. */
export function CatchUpSheet({ open, onOpenChange, archiveMode, onChanged }: { open: boolean; onOpenChange: (v: boolean) => void; archiveMode: ArchiveMode; onChanged: () => void }) {
  const [range, setRange] = useState<Range>("since_last_visit");
  const [groups, setGroups] = useState<{ key: string; label: string; ids: string[]; organisations: string[] }[]>([]);
  const [items, setItems] = useState<FeedCard[]>([]);
  const [since, setSince] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [archiving, setArchiving] = useState(false);
  const { handlers, dialogs } = useCardActions({ setItems, context: "catch_up", archiveMode, onChanged });

  useEffect(() => {
    if (!open) return;
    const ac = new AbortController();
    setLoading(true);
    setSelected(new Set());
    api<Resp>(`/api/feed/catch-up?range=${range}`, { signal: ac.signal })
      .then((r) => {
        setGroups(r.groups.map((g) => ({ key: g.key, label: g.label, ids: g.items.map((i) => i.id), organisations: g.organisations })));
        setItems(r.groups.flatMap((g) => g.items));
        setSince(r.since);
      })
      .catch((e) => (e as Error).name !== "AbortError" && toast.error((e as Error).message))
      .finally(() => setLoading(false));
    return () => ac.abort();
  }, [open, range]);

  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const lowPriority = items.filter((i) => i.overallScore < LOW_PRIORITY_SCORE && Date.now() - new Date(i.publishedAt ?? i.discoveredAt).getTime() > OLDER_THAN_MS && !i.saved);

  const toggle = (id: string) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  async function archiveSelected() {
    const ids = [...selected].filter((id) => byId.has(id));
    if (!ids.length) return;
    setArchiving(true);
    const removed = items.filter((i) => selected.has(i.id));
    setItems((prev) => prev.filter((i) => !selected.has(i.id)));
    try {
      const r = await api<{ archived: number; undoTokens: string[] }>("/api/signals/bulk-archive", { body: { ids } });
      setSelected(new Set());
      onChanged();
      toast(`Archived ${r.archived} signal${r.archived === 1 ? "" : "s"}`, {
        duration: 8000,
        action: {
          label: "Undo",
          onClick: async () => {
            try {
              for (const token of r.undoTokens) await api("/api/signals/undo", { body: { token } });
              setItems((prev) => [...prev, ...removed]);
              onChanged();
            } catch {
              toast.error("Could not undo every archive");
            }
          },
        },
      });
    } catch (e) {
      setItems((prev) => [...prev, ...removed]);
      toast.error((e as Error).message || "Could not archive the selected signals");
    } finally {
      setArchiving(false);
    }
  }

  const visibleGroups = groups.map((g) => ({ ...g, items: g.ids.map((id) => byId.get(id)).filter(Boolean) as FeedCard[] })).filter((g) => g.items.length);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent title="Catch me up" description={since ? `Unread developments since ${new Date(since).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "Unread developments, grouped by theme"} wide>
        <div className="mb-4 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Range">
          {RANGES.map((r) => (
            <button key={r.id} role="radio" aria-checked={range === r.id} onClick={() => setRange(r.id)} className={cn("rounded-full border px-3 py-1 text-xs", range === r.id ? "border-brand bg-brand-50 font-medium text-brand-700 dark:bg-brand/15 dark:text-brand" : "border-border text-muted hover:text-fg")}>
              {r.label}
            </button>
          ))}
        </div>
        {items.length ? (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-md bg-surface-2 px-3 py-2 text-xs text-muted">
            <span>{items.length} unread item{items.length === 1 ? "" : "s"}.</span>
            {lowPriority.length ? (
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set(lowPriority.map((i) => i.id)))}>Select {lowPriority.length} older low-priority item{lowPriority.length === 1 ? "" : "s"}</Button>
            ) : null}
            {selected.size ? (
              <>
                <Button size="sm" variant="outline" onClick={archiveSelected} disabled={archiving}>{archiving ? <Loader2 className="animate-spin" /> : <Archive />} Archive {selected.size} selected</Button>
                <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear selection</Button>
              </>
            ) : null}
          </div>
        ) : null}
        {loading ? (
          <p className="flex items-center gap-2 text-sm text-muted"><Loader2 className="size-4 animate-spin" /> Gathering developments…</p>
        ) : !visibleGroups.length ? (
          <EmptyState title="You’re all caught up.">There are no unread developments in this range.</EmptyState>
        ) : (
          <div className="space-y-6">
            {visibleGroups.map((g) => (
              <section key={g.key} aria-labelledby={`cu-${g.key}`}>
                <h3 id={`cu-${g.key}`} className="text-sm font-semibold capitalize">{g.label} <span className="font-normal text-muted">· {g.items.length}</span></h3>
                {g.organisations.length ? <p className="mb-2 text-xs text-muted">{g.organisations.join(", ")}</p> : null}
                <ul className="divide-y divide-border border-y border-border">
                  {g.items.map((c) => {
                    const href = safeHref(c.sourceUrl);
                    return (
                      <li key={c.id} className="flex items-start gap-3 py-2.5">
                        <input type="checkbox" className="mt-1 size-4 accent-[#059dc6]" checked={selected.has(c.id)} onChange={() => toggle(c.id)} aria-label={`Select ${c.headline}`} />
                        <div className="min-w-0 flex-1">
                          {href ? (
                            <a href={href} target="_blank" rel="noopener noreferrer" onClick={() => handlers.onOpen(c, href)} className="text-sm font-medium leading-snug hover:text-brand-700 hover:underline dark:hover:text-brand">{c.headline}</a>
                          ) : <span className="text-sm font-medium">{c.headline}</span>}
                          <p className="mt-0.5 text-xs text-muted">{c.sourceName} · {timeAgo(c.publishedAt ?? c.discoveredAt)} · {categoryLabel(c.category)}{c.updated ? " · Updated" : ""}</p>
                        </div>
                        <div className="flex shrink-0 items-center">
                          <Button size="icon" variant="ghost" onClick={() => handlers.onSave(c)} aria-label={c.saved ? "Remove from saved" : "Save"} aria-pressed={c.saved}>{c.saved ? <BookmarkCheck className="text-brand" /> : <Bookmark />}</Button>
                          <Button size="icon" variant="ghost" onClick={() => handlers.onMarkRead(c)} aria-label="Mark as read"><Check /></Button>
                          {href ? <Button size="icon" variant="ghost" asChild><a href={href} target="_blank" rel="noopener noreferrer" onClick={() => handlers.onOpen(c, href)} aria-label="Open original (new tab)"><ExternalLink /></a></Button> : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
        {dialogs}
      </SheetContent>
    </Sheet>
  );
}
