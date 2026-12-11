"use client";
import { useState } from "react";
import * as T from "@radix-ui/react-tabs";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { AdminSettingsProvider, ErrorBlock, LoadingBlock } from "./shared";
import { InterestsTab, PreferencesTab, useMe } from "./personal-tab";
import { OrganisationsTab, SourcesTab, UsersTab, WatchlistsTab } from "./admin-entities";
import { AiTab, LimitsTab, OrgContextTab, ScheduleTab, SearchTab, TelegramTab, WeightsTab } from "./admin-settings";

const PERSONAL = [
  { id: "interests", label: "Interests" },
  { id: "preferences", label: "Feed & privacy" },
] as const;

/** Administrator-only sections. Hidden for standard users; every endpoint behind them is also admin-guarded server-side. */
const ADMIN = [
  { id: "organisations", label: "Organisation watchlist" },
  { id: "watchlists", label: "Technologies & keywords" },
  { id: "sources", label: "Sources & RSS feeds" },
  { id: "context", label: "Organisation context" },
  { id: "schedule", label: "Agent schedule" },
  { id: "ai", label: "AI provider" },
  { id: "search", label: "Search & APIs" },
  { id: "telegram", label: "Telegram highlights" },
  { id: "limits", label: "Cost & limits" },
  { id: "weights", label: "Scoring weights" },
  { id: "users", label: "Users" },
] as const;

type TabId = (typeof PERSONAL)[number]["id"] | (typeof ADMIN)[number]["id"];

export function SettingsDrawer({ open, onOpenChange, isAdmin }: { open: boolean; onOpenChange: (v: boolean) => void; isAdmin: boolean }) {
  const [tab, setTab] = useState<TabId>("interests");
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent title="Settings" description={isAdmin ? "Your personal preferences and organisation-wide administration." : "Your personal interests and feed preferences."} wide className="sm:max-w-5xl [&>div:last-child]:p-0">
        {open ? <DrawerBody tab={tab} setTab={setTab} isAdmin={isAdmin} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function DrawerBody({ tab, setTab, isAdmin }: { tab: TabId; setTab: (t: TabId) => void; isAdmin: boolean }) {
  const me = useMe(true);
  const adminTab = ADMIN.some((a) => a.id === tab);
  const active: TabId = !isAdmin && adminTab ? "interests" : tab;

  const navItem = (id: TabId, label: string) => (
    <T.Trigger key={id} value={id} className="w-full whitespace-nowrap rounded-md px-3 py-1.5 text-left text-sm text-muted outline-none hover:bg-surface-2 hover:text-fg focus-visible:ring-2 focus-visible:ring-brand data-[state=active]:bg-brand-50 data-[state=active]:font-medium data-[state=active]:text-brand-700 md:whitespace-normal dark:data-[state=active]:bg-brand/15 dark:data-[state=active]:text-brand">
      {label}
    </T.Trigger>
  );
  const groupLabel = (text: string, first?: boolean) => <p className={cn("hidden px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted md:block", first ? "pt-1" : "pt-4")}>{text}</p>;

  return (
    <AdminSettingsProvider enabled={isAdmin && adminTab}>
      <T.Root value={active} onValueChange={(v) => setTab(v as TabId)} orientation="vertical" className="flex h-full flex-col md:flex-row">
        <T.List aria-label="Settings sections" className="flex shrink-0 gap-1 overflow-x-auto border-b border-border p-2 md:w-56 md:flex-col md:overflow-visible md:border-b-0 md:border-r md:p-3">
          {groupLabel("Personal", true)}
          {PERSONAL.map((p) => navItem(p.id, p.label))}
          {isAdmin ? (
            <>
              {groupLabel("Administration")}
              {ADMIN.map((a) => navItem(a.id, a.label))}
            </>
          ) : null}
        </T.List>
        <div className="min-w-0 flex-1 overflow-y-auto px-5 py-5">
          <T.Content value="interests" className="outline-none">
            {me.error ? <ErrorBlock message={me.error} onRetry={me.reload} /> : !me.data ? <LoadingBlock /> : <InterestsTab me={me.data} setMe={(m) => me.setData(m)} />}
          </T.Content>
          <T.Content value="preferences" className="outline-none">
            {me.error ? <ErrorBlock message={me.error} onRetry={me.reload} /> : !me.data ? <LoadingBlock /> : <PreferencesTab me={me.data} setMe={(m) => me.setData(m)} reload={me.reload} />}
          </T.Content>
          {isAdmin ? (
            <>
              <T.Content value="organisations" className="outline-none"><OrganisationsTab /></T.Content>
              <T.Content value="watchlists" className="outline-none"><WatchlistsTab /></T.Content>
              <T.Content value="sources" className="outline-none"><SourcesTab /></T.Content>
              <T.Content value="context" className="outline-none"><OrgContextTab /></T.Content>
              <T.Content value="schedule" className="outline-none"><ScheduleTab /></T.Content>
              <T.Content value="ai" className="outline-none"><AiTab /></T.Content>
              <T.Content value="search" className="outline-none"><SearchTab /></T.Content>
              <T.Content value="telegram" className="outline-none"><TelegramTab /></T.Content>
              <T.Content value="limits" className="outline-none"><LimitsTab /></T.Content>
              <T.Content value="weights" className="outline-none"><WeightsTab /></T.Content>
              <T.Content value="users" className="outline-none"><UsersTab /></T.Content>
            </>
          ) : null}
        </div>
      </T.Root>
    </AdminSettingsProvider>
  );
}
