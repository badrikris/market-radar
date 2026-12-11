"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUp, Archive, Bookmark, CheckCircle2, Lightbulb, Loader2, RefreshCw, Search, Settings2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { openDrawer } from "@/components/shell/header";
import { formatDateTime } from "@/lib/utils";
import { api, ApiError, type ArchiveMode, type FeedCard, type FeedStatus, type ListTab, type SessionTab } from "./client";
import { CardList, CardSkeletons, LoadMore } from "./card-list";
import { useCardActions } from "./use-card-actions";
import { ArchiveFilters, filterParams, type ArchiveFilterValues } from "./archive-filters";

const MAX_RENDERED = 300;
const POLL_MS = 120_000;

interface Common {
  compact: boolean;
  archiveMode: ArchiveMode;
  status: FeedStatus;
  themeLabels: Record<string, string>;
  onChanged: () => void;
}

function nextScan(status: FeedStatus) {
  return status.nextRunAt ? `Next scheduled scan: ${formatDateTime(status.nextRunAt, status.timezone)} IST.` : "No scan is scheduled.";
}

function FeedEmpty({ tab, status, hasFollows }: { tab: SessionTab; status: FeedStatus; hasFollows: boolean }) {
  if (!status.lastSuccessAt && status.running) {
    return (
      <EmptyState icon={<Loader2 className="animate-spin" />} title="The first intelligence run is in progress">
        Market Radar is collecting and analysing the last 30 days of market activity. Signals appear here as soon as the run completes.
      </EmptyState>
    );
  }
  if (!status.lastSuccessAt) {
    return (
      <EmptyState icon={<Sparkles />} title="No signals yet">
        The first intelligence run has not completed. {nextScan(status)}
        {status.isAdmin ? " Administrators can start a run now from the header." : ""}
      </EmptyState>
    );
  }
  if (tab === "following" && !hasFollows) {
    return (
      <EmptyState icon={<Settings2 />} title="You are not following anything yet" action={<Button variant="outline" size="sm" onClick={() => openDrawer("settings")}>Manage interests</Button>}>
        Follow companies, themes or technologies to build this view.
      </EmptyState>
    );
  }
  return (
    <EmptyState icon={<CheckCircle2 />} title="You’re all caught up.">
      {nextScan(status)} Earlier signals are in your <Link className="text-brand-700 hover:underline dark:text-brand" href="/feed?tab=archive">archive</Link>.
    </EmptyState>
  );
}

/** For You, Latest and Following: a server-side session snapshot keeps order stable while browsing. */
export function SessionFeed({ tab, hasFollows, ...c }: Common & { tab: SessionTab; hasFollows: boolean }) {
  const [items, setItems] = useState<FeedCard[]>([]);
  const [session, setSession] = useState<{ id: string; snapshotAt: string } | null>(null);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newCount, setNewCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const anchor = useRef<{ id: string; top: number } | null>(null);
  const { handlers, dialogs } = useCardActions({ setItems, context: "feed", archiveMode: c.archiveMode, onChanged: c.onChanged });

  type SessionResp = { sessionId: string; snapshotAt: string; items: FeedCard[]; nextOffset: number | null };
  type PageResp = { items: FeedCard[]; nextOffset: number | null };

  const start = useCallback(async (minItems = 0) => {
    const s = await api<SessionResp>(`/api/feed/session?tab=${tab}`);
    let list = s.items;
    let offset = s.nextOffset;
    // When refreshing deep in the list, load enough pages to keep the reader's place.
    for (let i = 0; i < 15 && offset != null && list.length < Math.min(minItems, MAX_RENDERED); i++) {
      const p = await api<PageResp>(`/api/feed/page?session=${s.sessionId}&offset=${offset}`);
      const seen = new Set(list.map((x) => x.id));
      list = [...list, ...p.items.filter((x) => !seen.has(x.id))];
      offset = p.nextOffset;
    }
    setSession({ id: s.sessionId, snapshotAt: s.snapshotAt });
    setItems(list);
    setNextOffset(offset);
    setNewCount(0);
  }, [tab]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    start().catch((e) => live && setError((e as Error).message)).finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [start]);

  const loadMore = useCallback(async () => {
    if (!session || nextOffset == null || loadingMore || items.length >= MAX_RENDERED) return;
    setLoadingMore(true);
    try {
      const p = await api<PageResp>(`/api/feed/page?session=${session.id}&offset=${nextOffset}`);
      setItems((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...p.items.filter((x) => !seen.has(x.id))];
      });
      setNextOffset(p.nextOffset);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) await start(items.length).catch(() => undefined);
      else setError((e as Error).message);
    } finally {
      setLoadingMore(false);
    }
  }, [session, nextOffset, loadingMore, items.length, start]);

  // "New signals available": poll against the session snapshot.
  useEffect(() => {
    if (!session) return;
    const poll = () => {
      if (document.visibilityState !== "visible") return;
      api<{ count: number }>(`/api/feed/new-count?since=${encodeURIComponent(session.snapshotAt)}`).then((r) => setNewCount(r.count), () => undefined);
    };
    const t = setInterval(poll, POLL_MS);
    return () => clearInterval(t);
  }, [session]);

  async function refreshKeepingPlace() {
    const cards = Array.from(document.querySelectorAll<HTMLElement>("[data-card-id]"));
    const first = cards.find((el) => el.getBoundingClientRect().bottom > 80);
    anchor.current = first ? { id: first.dataset.cardId!, top: first.getBoundingClientRect().top } : null;
    setRefreshing(true);
    try {
      await start(items.length);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }

  useLayoutEffect(() => {
    const a = anchor.current;
    if (!a || refreshing) return;
    anchor.current = null;
    const el = document.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(a.id)}"]`);
    if (el) window.scrollBy(0, el.getBoundingClientRect().top - a.top);
  }, [items, refreshing]);

  if (loading) return <CardSkeletons />;
  if (error && !items.length) {
    return <EmptyState tone="error" title="The feed could not be loaded" action={<Button size="sm" variant="outline" onClick={() => start().catch((e) => setError((e as Error).message))}>Try again</Button>}>{error}</EmptyState>;
  }

  return (
    <>
      {newCount > 0 ? (
        <div className="sticky top-16 z-20 flex justify-center py-1">
          <Button size="sm" className="rounded-full shadow-md" onClick={refreshKeepingPlace} disabled={refreshing}>
            {refreshing ? <Loader2 className="animate-spin" /> : <ArrowUp />} {newCount} new signal{newCount === 1 ? "" : "s"} available
          </Button>
        </div>
      ) : null}
      {items.length ? (
        <>
          <CardList items={items} compact={c.compact} context="feed" handlers={handlers} themeLabels={c.themeLabels} />
          {items.length >= MAX_RENDERED ? (
            <div className="py-8 text-center text-sm text-muted">
              You have reached the end of this session.{" "}
              <Button variant="link" size="sm" onClick={() => { window.scrollTo({ top: 0 }); start().catch(() => undefined); }}><RefreshCw className="size-3.5" /> Start a fresh session</Button>
            </div>
          ) : nextOffset != null ? (
            <LoadMore onVisible={loadMore} loading={loadingMore} enabled />
          ) : (
            <p className="py-8 text-center text-sm text-muted">You’re all caught up. {nextScan(c.status)}</p>
          )}
        </>
      ) : (
        <FeedEmpty tab={tab} status={c.status} hasFollows={hasFollows} />
      )}
      {dialogs}
    </>
  );
}

const EMPTY_FILTERS: ArchiveFilterValues = {};

/** Saved and Archive: keyset pagination; archive has filters, search and "Restore to feed". */
export function ListFeed({ tab, ...c }: Common & { tab: ListTab }) {
  const [items, setItems] = useState<FeedCard[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<ArchiveFilterValues>(EMPTY_FILTERS);
  const { handlers, dialogs } = useCardActions({ setItems, context: tab, archiveMode: c.archiveMode, onChanged: c.onChanged });
  const active = Object.values(filters).some(Boolean);

  const qs = useCallback((cur: string | null) => {
    const p = filterParams(filters, new URLSearchParams({ tab }));
    if (cur) p.set("cursor", cur);
    return `/api/feed/list?${p}`;
  }, [tab, filters]);

  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    setError(null);
    api<{ items: FeedCard[]; nextCursor: string | null }>(qs(null), { signal: ac.signal })
      .then((r) => { setItems(r.items); setCursor(r.nextCursor); setLoading(false); })
      .catch((e) => { if ((e as Error).name !== "AbortError") { setError((e as Error).message); setLoading(false); } });
    return () => ac.abort();
  }, [qs]);

  const loadMore = useCallback(async () => {
    if (!cursor || loadingMore || items.length >= MAX_RENDERED) return;
    setLoadingMore(true);
    try {
      const r = await api<{ items: FeedCard[]; nextCursor: string | null }>(qs(cursor));
      setItems((prev) => [...prev, ...r.items.filter((x) => !prev.some((p) => p.id === x.id))]);
      setCursor(r.nextCursor);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingMore(false);
    }
  }, [cursor, loadingMore, items.length, qs]);

  return (
    <>
      {tab === "archive" ? <ArchiveFilters value={filters} onChange={setFilters} /> : null}
      {loading ? <CardSkeletons /> : error && !items.length ? (
        <EmptyState tone="error" title="Could not load this list">{error}</EmptyState>
      ) : items.length ? (
        <>
          <CardList items={items} compact={c.compact} context={tab} handlers={handlers} themeLabels={c.themeLabels} />
          {cursor && items.length < MAX_RENDERED ? <LoadMore onVisible={loadMore} loading={loadingMore} enabled /> : <div className="h-10" />}
        </>
      ) : tab === "saved" ? (
        <EmptyState icon={<Bookmark />} title="Nothing saved yet">Save signals you want to come back to. Saved items stay saved after they are archived.</EmptyState>
      ) : active ? (
        <EmptyState icon={<Search />} title="No archived signals match these filters" action={<Button size="sm" variant="outline" onClick={() => setFilters(EMPTY_FILTERS)}>Clear filters</Button>} />
      ) : (
        <EmptyState icon={<Archive />} title="Your archive is empty">Signals you open, mark as read or hide are kept here. You can restore any of them to your feed.</EmptyState>
      )}
      {dialogs}
    </>
  );
}

interface SearchResp { items: FeedCard[]; insights: { id: string; title: string; evidence_level: number }[]; semantic: boolean }
const LEVELS = ["", "Hypothesis", "Emerging signal", "Supported insight", "Validated opportunity"];

/** Search across unread and archived signals, with associated insights. */
export function SearchResults({ q, ...c }: Common & { q: string }) {
  const [data, setData] = useState<SearchResp | null>(null);
  const [items, setItems] = useState<FeedCard[]>([]);
  const [error, setError] = useState<string | null>(null);
  const { handlers, dialogs } = useCardActions({ setItems, context: "search", archiveMode: c.archiveMode, onChanged: c.onChanged });

  useEffect(() => {
    const ac = new AbortController();
    setData(null);
    setError(null);
    if (!q.trim()) return;
    api<SearchResp>(`/api/feed/search?q=${encodeURIComponent(q)}`, { signal: ac.signal })
      .then((r) => { setData(r); setItems(r.items); })
      .catch((e) => (e as Error).name !== "AbortError" && setError((e as Error).message));
    return () => ac.abort();
  }, [q]);

  if (!q.trim()) return <EmptyState icon={<Search />} title="Search signals and insights">Use the search box in the header to search across your feed and archive.</EmptyState>;
  if (error) return <EmptyState tone="error" title="Search failed">{error}</EmptyState>;
  if (!data) return <CardSkeletons n={3} />;
  return (
    <>
      <p className="mb-1 text-sm text-muted">
        {items.length} signal{items.length === 1 ? "" : "s"} matching “{q}”{data.semantic ? "" : " · keyword search"}
      </p>
      {data.insights.length ? (
        <section className="my-4 rounded-md border border-border p-4" aria-labelledby="search-insights">
          <h3 id="search-insights" className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted"><Lightbulb className="size-3.5" /> Related insights</h3>
          <ul className="space-y-1.5 text-sm">
            {data.insights.map((i) => (
              <li key={i.id} className="flex flex-wrap items-baseline gap-2">
                <Link href={`/intelligence?insight=${i.id}`} className="font-medium text-brand-700 hover:underline dark:text-brand">{i.title}</Link>
                <span className="text-xs text-muted">Level {i.evidence_level} · {LEVELS[i.evidence_level] ?? ""}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {items.length ? (
        <CardList items={items} compact={c.compact} context="search" handlers={handlers} themeLabels={c.themeLabels} />
      ) : (
        <EmptyState icon={<Search />} title={`No results for “${q}”`}>Try different words, an organisation name, or fewer terms.</EmptyState>
      )}
      {dialogs}
    </>
  );
}
