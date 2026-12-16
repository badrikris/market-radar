"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, Loader2, LogOut, Moon, Play, Receipt, Search, Settings, Sun, User } from "lucide-react";
import { toast } from "sonner";
import { Logo } from "./logo";
import { Button } from "@/components/ui/button";
import { Dropdown, DropdownContent, DropdownItem, DropdownLabel, DropdownSeparator, DropdownTrigger } from "@/components/ui/dropdown";
import { Tip } from "@/components/ui/tooltip";
import { SettingsDrawer } from "@/components/settings/settings-drawer";
import { AdminDrawer, type AdminTab } from "@/components/admin/admin-drawer";
import type { AppStatus } from "@/lib/status/status";
import { cn, formatDateTime, timeAgo } from "@/lib/utils";

export interface HeaderUser { name: string; email: string; role: "admin" | "user"; loginDisabled?: boolean }

export function Header({ user, initialStatus }: { user: HeaderUser; initialStatus: AppStatus }) {
  const pathname = usePathname();
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [q, setQ] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminTab, setAdminTab] = useState<AdminTab>("billing");
  const openAdmin = useCallback((t: AdminTab) => {
    setAdminTab(t);
    setAdminOpen(true);
  }, []);
  const [starting, setStarting] = useState(false);

  const refresh = useCallback(async () => {
    const r = await fetch("/api/status");
    if (r.ok) setStatus(await r.json());
  }, []);

  // When a run finishes, reload the server-rendered page so the new briefing and feed appear without a manual reload.
  const wasRunning = useRef(!!initialStatus.current);
  const isRunning = !!status.current;
  useEffect(() => {
    if (wasRunning.current && !isRunning) router.refresh();
    wasRunning.current = isRunning;
  }, [isRunning, router]);

  useEffect(() => {
    const t = setInterval(refresh, status.current ? 10_000 : 60_000);
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (d === "admin") openAdmin("runs");
      else if (d === "billing") openAdmin("billing");
      else setSettingsOpen(true);
    };
    window.addEventListener("mr:open", onOpen);
    window.addEventListener("mr:refresh-status", refresh);
    return () => {
      clearInterval(t);
      window.removeEventListener("mr:open", onOpen);
      window.removeEventListener("mr:refresh-status", refresh);
    };
  }, [refresh, status.current, openAdmin]);

  async function runNow() {
    setStarting(true);
    const r = await fetch("/api/runs", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    setStarting(false);
    const j = await r.json().catch(() => ({}));
    if (r.ok) toast.success(j.message ?? "Intelligence run started");
    else toast.error(j.error ?? "Could not start a run");
    refresh();
  }

  const nav = [
    { href: "/intelligence", label: "Market Intelligence" },
    { href: "/feed", label: "Market Feed", count: status.unread },
    { href: "/companies", label: "Companies" },
    { href: "/value-chain", label: "Value Chain" },
    { href: "/resources", label: "Resources" },
  ];

  const runState = status.current ? "running" : status.lastRun?.status === "failed" ? "error" : status.lastRun?.status === "partial" ? "partial" : status.lastSuccessAt ? "ok" : "never";

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-3 px-4">
        <Link href="/feed" className="shrink-0" aria-label="Market Radar home"><Logo /></Link>
        <nav className="ml-4 hidden items-center gap-1 md:flex" aria-label="Primary">
          {nav.map((n) => (
            <Link key={n.href} href={n.href} className={cn("flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm", pathname.startsWith(n.href) ? "bg-surface-2 font-medium text-fg" : "text-muted hover:text-fg")}>
              {n.label}
              {n.count ? <span className="rounded-full bg-brand px-1.5 text-[11px] font-semibold leading-4 text-white">{n.count > 99 ? "99+" : n.count}</span> : null}
            </Link>
          ))}
        </nav>
        <form
          className="ml-auto hidden max-w-sm flex-1 lg:block"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            if (q.trim()) router.push(`/feed?tab=search&q=${encodeURIComponent(q.trim())}`);
          }}
        >
          <label className="relative block">
            <span className="sr-only">Search signals and insights</span>
            <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search signals, companies, themes" className="h-9 w-full rounded-md border border-border bg-surface-2 pl-8 pr-3 text-sm placeholder:text-muted focus:border-brand focus:bg-surface focus:outline-none" />
          </label>
        </form>
        <Tip label={runState === "running" ? "Agent is running" : status.lastSuccessAt ? `Last successful run ${formatDateTime(status.lastSuccessAt, status.timezone)} IST` : "No successful run yet"}>
          <button onClick={() => user.role === "admin" && openAdmin("billing")} className="ml-auto hidden items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted hover:bg-surface-2 sm:flex lg:ml-0">
            {runState === "running" ? <Loader2 className="size-3.5 animate-spin text-brand" /> : runState === "error" ? <AlertTriangle className="size-3.5 text-red-600" /> : runState === "partial" ? <AlertTriangle className="size-3.5 text-amber-600" /> : runState === "ok" ? <CheckCircle2 className="size-3.5 text-emerald-600" /> : <Activity className="size-3.5" />}
            <span>{runState === "running" ? "Agent running…" : status.lastSuccessAt ? `Updated ${timeAgo(status.lastSuccessAt)}` : "Not yet run"}</span>
          </button>
        </Tip>
        {user.role === "admin" ? (
          <Button size="sm" variant="outline" onClick={runNow} disabled={starting || !!status.current} className="hidden sm:inline-flex">
            {starting || status.current ? <Loader2 className="animate-spin" /> : <Play />} Run now
          </Button>
        ) : null}
        <Tip label="Settings">
          <Button size="icon" variant="ghost" onClick={() => setSettingsOpen(true)} aria-label="Settings"><Settings /></Button>
        </Tip>
        <Dropdown>
          <DropdownTrigger asChild>
            <button className="flex size-8 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700 dark:bg-brand/20 dark:text-brand" aria-label="Profile">
              {user.name ? user.name[0].toUpperCase() : <User className="size-4" />}
            </button>
          </DropdownTrigger>
          <DropdownContent>
            <DropdownLabel>{user.name || user.email}<br />{user.email}{user.role === "admin" ? " · Administrator" : ""}</DropdownLabel>
            <DropdownSeparator />
            <DropdownItem onSelect={() => setSettingsOpen(true)}><Settings /> Settings</DropdownItem>
            {user.role === "admin" ? <DropdownItem onSelect={() => openAdmin("billing")}><Receipt /> Billing &amp; runs</DropdownItem> : null}
            {user.role === "admin" ? <DropdownItem onSelect={() => openAdmin("runs")}><Activity /> Operations</DropdownItem> : null}
            <DropdownItem
              onSelect={() => {
                const dark = document.documentElement.classList.toggle("dark");
                localStorage.setItem("mr-theme", dark ? "dark" : "light");
              }}
            >
              <Sun className="dark:hidden" /><Moon className="hidden dark:block" /> Toggle theme
            </DropdownItem>
            {user.loginDisabled ? null : (
              <>
                <DropdownSeparator />
                <DropdownItem
                  onSelect={async () => {
                    await fetch("/api/auth/logout", { method: "POST" });
                    window.location.href = "/login";
                  }}
                >
                  <LogOut /> Sign out
                </DropdownItem>
              </>
            )}
          </DropdownContent>
        </Dropdown>
      </div>
      <nav className="flex border-t border-border md:hidden" aria-label="Primary mobile">
        {nav.map((n) => (
          <Link key={n.href} href={n.href} className={cn("flex flex-1 items-center justify-center gap-1.5 py-2 text-sm", pathname.startsWith(n.href) ? "border-b-2 border-brand font-medium" : "text-muted")}>
            {n.label.replace("Market ", "")}
            {n.count ? <span className="rounded-full bg-brand px-1.5 text-[11px] font-semibold leading-4 text-white">{n.count}</span> : null}
          </Link>
        ))}
      </nav>
      <SettingsDrawer open={settingsOpen} onOpenChange={setSettingsOpen} isAdmin={user.role === "admin"} />
      {user.role === "admin" ? <AdminDrawer open={adminOpen} onOpenChange={setAdminOpen} tab={adminTab} onTabChange={setAdminTab} /> : null}
    </header>
  );
}

/** Opens the settings drawer, the admin drawer or its Billing & runs tab from anywhere. */
export function openDrawer(which: "settings" | "admin" | "billing") {
  window.dispatchEvent(new CustomEvent("mr:open", { detail: which }));
}
