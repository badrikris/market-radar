import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { FeedApp } from "@/components/feed/feed-app";
import type { ArchiveMode, Tab } from "@/components/feed/client";
import { getCurrentUser } from "@/lib/auth/current";
import { getDb } from "@/lib/db/client";
import { getAppStatus } from "@/lib/status/status";
import { THEMES } from "@/lib/config/taxonomy";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Market Feed" };

const TABS = new Set(["for_you", "latest", "following", "saved", "archive", "search"]);

export default async function FeedPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const tabParam = one(sp.tab);
  const q = one(sp.q).slice(0, 300);
  const tab = (TABS.has(tabParam) ? tabParam : q ? "search" : "for_you") as Tab;

  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const db = await getDb();
  const [status, prefs, themes] = await Promise.all([
    getAppStatus(db, user.id),
    db.query<{ compact_mode: boolean; archive_mode: ArchiveMode }>("select compact_mode, archive_mode from user_preferences where user_id = $1", [user.id]),
    db.query<{ slug: string; name: string }>("select slug, name from themes"),
  ]);
  const themeLabels: Record<string, string> = Object.fromEntries(Object.entries(THEMES).map(([k, v]) => [k, v.name]));
  for (const t of themes.rows) themeLabels[t.slug] = t.name;

  return (
    <AppShell>
      <Suspense>
        <FeedApp
          initialTab={tab}
          initialQ={q}
          compactMode={prefs.rows[0]?.compact_mode ?? false}
          archiveMode={prefs.rows[0]?.archive_mode ?? "on_open"}
          themeLabels={themeLabels}
          status={{
            lastSuccessAt: status.lastSuccessAt,
            running: !!status.current,
            nextRunAt: status.nextRunAt,
            timezone: status.timezone,
            aiConfigured: status.ai.configured,
            isAdmin: user.role === "admin",
          }}
        />
      </Suspense>
    </AppShell>
  );
}
