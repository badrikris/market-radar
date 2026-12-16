"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, Compass, LayoutList, Rows3, Zap } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Tip } from "@/components/ui/tooltip";
import { openDrawer } from "@/components/shell/header";
import { cn } from "@/lib/utils";
import { api, isSessionTab, type ArchiveMode, type FeedStatus, type SidebarData, type Tab } from "./client";
import { CatchUpSheet } from "./catch-up-sheet";
import { DiscoverySidebar, FollowList, LeftNav, TABS } from "./sidebars";
import { ViewerProvider } from "./viewer";
import { ListFeed, SearchResults, SessionFeed } from "./feed-views";

const VALID_TABS = new Set<Tab>(["for_you", "latest", "following", "saved", "archive", "search"]);
const TAB_TITLES: Record<Tab, string> = { for_you: "For You", latest: "Latest", following: "Following", saved: "Saved", archive: "Archive", search: "Search" };

export function FeedApp({ initialTab, initialQ, status, compactMode, archiveMode, themeLabels }: {
  initialTab: Tab; initialQ: string; status: FeedStatus; compactMode: boolean; archiveMode: ArchiveMode; themeLabels: Record<string, string>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const rawTab = (sp.get("tab") ?? initialTab) as Tab;
  const tab: Tab = VALID_TABS.has(rawTab) ? rawTab : "for_you";
  const q = sp.get("q") ?? initialQ;

  const [compact, setCompact] = useState(compactMode);
  const [sidebar, setSidebar] = useState<SidebarData | null>(null);
  const [catchUpOpen, setCatchUpOpen] = useState(false);
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadSidebar = useCallback(() => {
    api<SidebarData>("/api/feed/sidebar").then(setSidebar, () => undefined);
  }, []);
  useEffect(loadSidebar, [loadSidebar]);

  /** Debounced refresh of counts and follows after any action. */
  const onChanged = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      loadSidebar();
      window.dispatchEvent(new Event("mr:refresh-status"));
    }, 600);
  }, [loadSidebar]);

  const goTab = (t: Tab) => {
    router.push(`${pathname}?tab=${t}`, { scroll: false });
    setDiscoverOpen(false);
    window.scrollTo({ top: 0 });
  };
  const search = (term: string) => {
    router.push(`${pathname}?tab=search&q=${encodeURIComponent(term)}`, { scroll: false });
    setDiscoverOpen(false);
  };

  function toggleCompact() {
    const next = !compact;
    setCompact(next);
    // Persisted per user; a failure only means the choice is not remembered.
    api("/api/me/preferences", { method: "PATCH", body: { compactMode: next } }).catch(() => undefined);
  }

  async function followFromSidebar(kind: "organisation" | "theme", value: string, label: string) {
    try {
      await api("/api/me/follow", { body: { kind, value, on: true } });
      toast.success(`Following ${label}`);
      onChanged();
    } catch (e) {
      toast.error((e as Error).message || "Could not follow");
    }
  }

  const common = { compact, archiveMode, status, themeLabels, onChanged };
  const hasFollows = !sidebar || sidebar.follows.organisation.length + sidebar.follows.theme.length + sidebar.follows.technology.length > 0;

  return (
    <ViewerProvider isAdmin={status.isAdmin}>
    <div className="grid gap-8 md:grid-cols-[180px_minmax(0,1fr)] xl:grid-cols-[200px_minmax(0,680px)_260px] xl:justify-between">
      <div className="hidden md:block">
        <div className="glass sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto rounded-xl p-3">
          <LeftNav tab={tab} onTab={goTab} data={sidebar} />
        </div>
      </div>

      <div className="glass min-w-0 rounded-xl px-4 pt-3 sm:px-5 sm:pt-4">
        {/* Mobile: compact horizontal tab bar; sidebars move into a bottom sheet. */}
        <div className="-mx-4 mb-3 flex items-center gap-1 overflow-x-auto border-b border-border px-4 md:hidden" role="tablist" aria-label="Feed views">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => goTab(t.id)} className={cn("-mb-px shrink-0 border-b-2 px-2.5 py-2 text-sm", tab === t.id ? "border-brand font-medium text-fg" : "border-transparent text-muted")}>
              {t.label}{t.id === "for_you" && sidebar?.unread ? <span className="ml-1 text-xs text-brand">{sidebar.unread}</span> : null}
            </button>
          ))}
        </div>

        <div className="mb-1 flex items-center gap-2">
          <h1 className="text-lg font-semibold tracking-tight">{tab === "search" ? "Search results" : TAB_TITLES[tab]}</h1>
          <div className="ml-auto flex items-center gap-1">
            <Button size="sm" variant="ghost" className="xl:hidden" onClick={() => setCatchUpOpen(true)}><Zap /> Catch me up</Button>
            <Button size="sm" variant="ghost" className="xl:hidden" onClick={() => setDiscoverOpen(true)}><Compass /> Discover</Button>
            <Tip label={compact ? "Comfortable view" : "Compact view"}>
              <Button size="icon" variant="ghost" onClick={toggleCompact} aria-pressed={compact} aria-label="Compact view">{compact ? <LayoutList /> : <Rows3 />}</Button>
            </Tip>
          </div>
        </div>

        {!status.aiConfigured ? (
          <div className="my-3 flex items-start gap-2 rounded-md border border-amber-300/70 bg-amber-50/60 px-3 py-2 text-[13px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/5 dark:text-amber-300" role="status">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>
              AI is not configured. The feed still works with rule-based classification, but “Why it matters” and other AI interpretation are unavailable.
              {status.isAdmin ? <> <button className="font-medium underline underline-offset-2" onClick={() => openDrawer("admin")}>Configure AI</button></> : " Ask an administrator to configure an AI provider."}
            </p>
          </div>
        ) : null}

        {isSessionTab(tab) ? (
          <SessionFeed key={tab} tab={tab} hasFollows={hasFollows} {...common} />
        ) : tab === "search" ? (
          <SearchResults key={`search:${q}`} q={q} {...common} />
        ) : (
          <ListFeed key={tab} tab={tab} {...common} />
        )}
      </div>

      <div className="hidden xl:block">
        <div className="glass sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto rounded-xl p-3">
          <DiscoverySidebar data={sidebar} onCatchUp={() => setCatchUpOpen(true)} onFollow={followFromSidebar} onSearch={search} />
        </div>
      </div>

      <Sheet open={discoverOpen} onOpenChange={setDiscoverOpen}>
        <SheetContent side="bottom" title="Discover">
          <div className="space-y-6">
            <div className="md:hidden">
              <FollowList data={sidebar} onTab={goTab} />
              <Button variant="ghost" size="sm" className="mt-2 text-muted" onClick={() => { setDiscoverOpen(false); openDrawer("settings"); }}>Manage interests</Button>
            </div>
            <DiscoverySidebar data={sidebar} onCatchUp={() => { setDiscoverOpen(false); setCatchUpOpen(true); }} onFollow={followFromSidebar} onSearch={search} />
          </div>
        </SheetContent>
      </Sheet>
      <CatchUpSheet open={catchUpOpen} onOpenChange={setCatchUpOpen} archiveMode={archiveMode} onChanged={onChanged} />
    </div>
    </ViewerProvider>
  );
}
