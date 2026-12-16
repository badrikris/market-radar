"use client";
import Link from "next/link";
import { Archive, ArrowRight, Bookmark, Building2, Clock, Cpu, Plus, Radio, Settings2, Sparkles, Tag, TrendingUp, Users, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/states";
import { openDrawer } from "@/components/shell/header";
import { cn } from "@/lib/utils";
import { safeHref, type SidebarData, type Tab } from "./client";

export const TABS: { id: Tab; label: string; icon: typeof Sparkles }[] = [
  { id: "for_you", label: "For You", icon: Sparkles },
  { id: "latest", label: "Latest", icon: Clock },
  { id: "following", label: "Following", icon: Users },
  { id: "saved", label: "Saved", icon: Bookmark },
  { id: "archive", label: "Archive", icon: Archive },
];

function Heading({ children }: { children: React.ReactNode }) {
  return <h3 className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wide text-muted">{children}</h3>;
}

/** Left navigation: feed views, followed interests and a link to manage them. */
export function LeftNav({ tab, onTab, data }: { tab: Tab; onTab: (t: Tab) => void; data: SidebarData | null }) {
  return (
    <nav aria-label="Feed views" className="space-y-6 text-sm">
      <ul className="space-y-0.5">
        {TABS.map((t) => (
          <li key={t.id}>
            <button
              onClick={() => onTab(t.id)}
              aria-current={tab === t.id ? "page" : undefined}
              className={cn("flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left focus-visible:outline-2 focus-visible:outline-brand", tab === t.id ? "bg-surface-2 font-medium text-fg" : "text-muted hover:bg-surface-2/60 hover:text-fg")}
            >
              <t.icon className="size-4" aria-hidden />
              <span className="flex-1">{t.label}</span>
              {t.id === "for_you" && data?.unread ? <span className="rounded-full bg-brand-50 px-1.5 text-[11px] font-semibold text-brand-700 dark:bg-brand/15 dark:text-brand" aria-label={`${data.unread} unread`}>{data.unread > 99 ? "99+" : data.unread}</span> : null}
            </button>
          </li>
        ))}
      </ul>
      <FollowList data={data} onTab={onTab} />
      <Button variant="ghost" size="sm" className="w-full justify-start text-muted" onClick={() => openDrawer("settings")}>
        <Settings2 /> Manage interests
      </Button>
    </nav>
  );
}

export function FollowList({ data, onTab }: { data: SidebarData | null; onTab: (t: Tab) => void }) {
  if (!data) return <div className="space-y-2 px-2"><Skeleton className="h-3 w-24" /><Skeleton className="h-3 w-32" /></div>;
  const groups: { title: string; icon: typeof Building2; items: string[] }[] = [
    { title: "Companies", icon: Building2, items: data.follows.organisation },
    { title: "Themes", icon: Tag, items: data.follows.theme.map((t) => t.name) },
    { title: "Technologies", icon: Cpu, items: data.follows.technology },
  ];
  if (groups.every((g) => !g.items.length)) {
    return <p className="px-2 text-xs leading-relaxed text-muted">Follow companies, themes and technologies to shape For You and Following.</p>;
  }
  return (
    <div className="space-y-4">
      {groups.filter((g) => g.items.length).map((g) => (
        <div key={g.title}>
          <Heading>{g.title}</Heading>
          <ul className="space-y-0.5">
            {g.items.slice(0, 8).map((v) => (
              <li key={v}>
                <button onClick={() => onTab("following")} className="flex w-full items-center gap-2 truncate rounded px-2 py-1 text-left text-[13px] text-fg/80 hover:bg-surface-2/60">
                  <g.icon className="size-3.5 shrink-0 text-muted" aria-hidden /> <span className="truncate">{v}</span>
                </button>
              </li>
            ))}
            {g.items.length > 8 ? <li className="px-2 text-xs text-muted">+{g.items.length - 8} more</li> : null}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** Right discovery column: secondary and subtle. Every count is computed from stored signals. */
export function DiscoverySidebar({ data, onCatchUp, onFollow, onSearch }: {
  data: SidebarData | null; onCatchUp: () => void; onFollow: (kind: "organisation" | "theme", value: string, label: string) => void; onSearch: (q: string) => void;
}) {
  return (
    <aside aria-label="Discover" className="space-y-6 text-sm">
      <div className="space-y-2">
        <Button variant="outline" className="w-full" onClick={onCatchUp}><Zap /> Catch me up</Button>
        <Link href="/intelligence" className="flex items-center justify-between rounded-md px-2 py-1.5 text-[13px] text-muted hover:bg-surface-2/60 hover:text-fg">
          <span className="flex items-center gap-2"><Radio className="size-4" /> Market Intelligence</span><ArrowRight className="size-3.5" />
        </Link>
      </div>
      {!data ? (
        <div className="space-y-3 px-2"><Skeleton className="h-3 w-28" /><Skeleton className="h-3 w-40" /><Skeleton className="h-3 w-32" /></div>
      ) : (
        <>
          <section>
            <Heading>Today</Heading>
            <p className="px-2 text-[13px] text-fg/80">
              {data.today.read} read · {data.today.opened} opened · {data.today.saved} saved
            </p>
          </section>
          {data.trendingThemes.length ? (
            <section>
              <Heading>Trending themes · 7 days</Heading>
              <ul className="space-y-0.5">
                {data.trendingThemes.map((t) => (
                  <li key={t.slug}>
                    <button onClick={() => onSearch(t.name)} className="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-[13px] text-fg/80 hover:bg-surface-2/60">
                      <span className="truncate">{t.name}</span><span className="text-xs tabular-nums text-muted">{t.count}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {data.companies.length ? (
            <section>
              <Heading>Companies making news</Heading>
              <ul className="space-y-0.5">
                {data.companies.map((c) => (
                  <li key={c.name}>
                    <Link href={`/companies/find?name=${encodeURIComponent(c.name)}`} title={`Open the ${c.name} profile`} className="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-[13px] text-fg/80 hover:bg-surface-2/60">
                      <span className="truncate">{c.name}</span><span className="text-xs tabular-nums text-muted">{c.count}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {data.technologies.length ? (
            <section>
              <Heading>Emerging technologies</Heading>
              <ul className="space-y-0.5">
                {data.technologies.map((t) => (
                  <li key={t.name} className="flex items-center justify-between gap-2 px-2 py-1 text-[13px] text-fg/80">
                    <span className="truncate">{t.name}</span>
                    <span className="flex items-center gap-1 text-xs tabular-nums text-muted" title={`${t.count} this week, ${t.previous} in the previous three weeks`}>
                      {t.count > t.previous ? <TrendingUp className="size-3 text-emerald-600" aria-hidden /> : null}{t.count}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {data.recommended.length ? (
            <section>
              <Heading>Recommended to follow</Heading>
              <ul className="space-y-1">
                {data.recommended.map((r) => (
                  <li key={`${r.kind}:${r.value}`} className="flex items-start justify-between gap-2 px-2">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] text-fg/80">{r.label}</p>
                      <p className="text-[11px] text-muted">{r.reason}</p>
                    </div>
                    <Button size="icon" variant="ghost" className="size-7 shrink-0" onClick={() => onFollow(r.kind, r.value, r.label)} aria-label={`Follow ${r.label}`}><Plus /></Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {data.discovery && safeHref(data.discovery.sourceUrl) ? (
            <section>
              <Heading>Unexpected discovery</Heading>
              <div className="rounded-md border border-border p-3">
                <a href={safeHref(data.discovery.sourceUrl)!} target="_blank" rel="noopener noreferrer" className="text-[13px] font-medium leading-snug text-fg hover:text-brand-700 hover:underline dark:hover:text-brand">
                  {data.discovery.headline}
                </a>
                <p className="mt-1 text-[11px] text-muted">{data.discovery.sourceName} · {data.discovery.reason}</p>
              </div>
            </section>
          ) : null}
        </>
      )}
    </aside>
  );
}
