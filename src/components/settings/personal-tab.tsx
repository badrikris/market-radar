"use client";
import { useMemo, useState } from "react";
import { Ban, Check, Eraser, Plus, RotateCcw, Search, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, Switch } from "@/components/ui/fields";
import { cn, humanise } from "@/lib/utils";
import { api, ConfirmButton, mutate, Section, useResource } from "./shared";

export interface MeData {
  user: { id: string; email: string; name: string; role: "admin" | "user" };
  preferences: { archiveMode: "on_open" | "on_mark_read" | "on_confirm"; explorationLevel: number; compactMode: boolean; notifications: { briefing: boolean; material_updates: boolean }; recommendationsResetAt: string | null };
  follows: { organisation: string[]; theme: string[]; technology: string[]; product: string[] };
  blockedSources: string[];
  assignedProducts: string[];
  options: { products: { name: string; description: string }[]; organisations: { name: string; orgType: string; onWatchlist: boolean }[]; themes: { slug: string; name: string }[]; technologies: string[]; sources: string[] };
}

type FollowKind = "organisation" | "theme" | "technology";

export function useMe(enabled: boolean) {
  return useResource<MeData>(enabled ? "/api/me" : null);
}

/** Personal interests: explicit follows and assigned products. */
export function InterestsTab({ me, setMe }: { me: MeData; setMe: (m: MeData) => void }) {
  async function toggle(kind: FollowKind, value: string, on: boolean) {
    const prev = me;
    const list = on ? [...me.follows[kind], value] : me.follows[kind].filter((v) => v !== value);
    setMe({ ...me, follows: { ...me.follows, [kind]: list } });
    const ok = await mutate(() => api("/api/me/follow", { body: { kind, value, on } }));
    if (!ok) setMe(prev);
  }

  async function setProducts(products: string[]) {
    const prev = me;
    setMe({ ...me, assignedProducts: products });
    const out = await mutate(() => api<MeData>("/api/me/preferences", { method: "PATCH", body: { assignedProducts: products } }));
    if (out) setMe(out);
    else setMe(prev);
  }

  const themeLabel = useMemo(() => Object.fromEntries(me.options.themes.map((t) => [t.slug, t.name])), [me.options.themes]);

  return (
    <div className="space-y-6">
      <Section title="Assigned products" description="Signals relevant to the products you work on are prioritised in your feed and briefings.">
        <div className="grid gap-2 sm:grid-cols-2">
          {me.options.products.map((p) => {
            const on = me.assignedProducts.includes(p.name);
            return (
              <label key={p.name} className={cn("flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2.5 text-sm", on ? "border-brand bg-brand-50/60 dark:bg-brand/10" : "border-border hover:bg-surface-2")}>
                <input type="checkbox" className="mt-0.5 accent-[#059dc6]" checked={on} onChange={() => setProducts(on ? me.assignedProducts.filter((x) => x !== p.name) : [...me.assignedProducts, p.name])} />
                <span>
                  <span className="font-medium">{p.name}</span>
                  <span className="mt-0.5 block text-xs text-muted">{p.description}</span>
                </span>
              </label>
            );
          })}
        </div>
      </Section>
      <FollowPicker title="Organisations" description="Follow publishers, competitors and technology providers." kind="organisation" followed={me.follows.organisation}
        options={me.options.organisations.map((o) => ({ value: o.name, label: o.name, hint: humanise(o.orgType) }))} onToggle={toggle} />
      <FollowPicker title="Themes" description="Recurring patterns tracked across many signals." kind="theme" followed={me.follows.theme}
        options={me.options.themes.map((t) => ({ value: t.slug, label: t.name }))} labelFor={(v) => themeLabel[v] ?? humanise(v)} onToggle={toggle} />
      <FollowPicker title="Technologies" description="From the organisation's technology watchlist." kind="technology" followed={me.follows.technology}
        options={me.options.technologies.map((t) => ({ value: t, label: t }))} onToggle={toggle} />
    </div>
  );
}

function FollowPicker({ title, description, kind, followed, options, onToggle, labelFor }: {
  title: string; description: string; kind: FollowKind; followed: string[]; options: { value: string; label: string; hint?: string }[];
  onToggle: (kind: FollowKind, value: string, on: boolean) => void; labelFor?: (v: string) => string;
}) {
  const [q, setQ] = useState("");
  const [showAll, setShowAll] = useState(false);
  const set = new Set(followed);
  const filtered = options.filter((o) => !set.has(o.value) && (!q || o.label.toLowerCase().includes(q.toLowerCase())));
  const visible = showAll || q ? filtered : filtered.slice(0, 18);
  const label = (v: string) => labelFor?.(v) ?? options.find((o) => o.value === v)?.label ?? v;
  return (
    <Section title={title} description={description}>
      <div className="mb-3 flex min-h-8 flex-wrap gap-1.5">
        {followed.length ? followed.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-full border border-brand/40 bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700 dark:bg-brand/15 dark:text-brand">
            <Check className="size-3" /> {label(v)}
            <button onClick={() => onToggle(kind, v, false)} className="ml-0.5 rounded-full hover:text-fg" aria-label={`Unfollow ${label(v)}`}><X className="size-3" /></button>
          </span>
        )) : <span className="text-xs text-muted">Not following any {title.toLowerCase()} yet.</span>}
      </div>
      <label className="relative mb-2 block max-w-xs">
        <span className="sr-only">Search {title.toLowerCase()}</span>
        <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${title.toLowerCase()}`} className="h-8 w-full rounded-md border border-border bg-surface pl-8 pr-2 text-sm focus:border-brand focus:outline-none" />
      </label>
      <div className="flex flex-wrap gap-1.5">
        {visible.map((o) => (
          <button key={o.value} onClick={() => onToggle(kind, o.value, true)} className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs hover:border-brand hover:text-brand-700 dark:hover:text-brand" title={o.hint}>
            <Plus className="size-3" /> {o.label}
          </button>
        ))}
        {!q && filtered.length > visible.length ? <Button variant="link" size="sm" className="h-auto" onClick={() => setShowAll(true)}>Show all {filtered.length}</Button> : null}
        {!visible.length ? <span className="text-xs text-muted">No matches.</span> : null}
      </div>
    </Section>
  );
}

const ARCHIVE_MODES = [
  { value: "on_open", title: "When I open the original source", body: "Opening a signal's source moves it to your Archive straight away. Best if you read everything you open. You can undo for a few seconds, and material updates bring it back." },
  { value: "on_mark_read", title: "When I mark it as read", body: "Opening the source only records that you opened it. The signal stays in your feed until you choose Mark as read." },
  { value: "on_confirm", title: "Ask me after I open it", body: "When you come back from the source, Market Radar asks whether you have read it before archiving. Nothing is archived without your confirmation." },
] as const;

/** Feed preferences, notifications, blocked sources and privacy actions. */
export function PreferencesTab({ me, setMe, reload }: { me: MeData; setMe: (m: MeData) => void; reload: () => Promise<void> }) {
  const [exploration, setExploration] = useState(me.preferences.explorationLevel);
  const [blockPick, setBlockPick] = useState("");

  async function patch(body: Record<string, unknown>, success?: string) {
    const out = await mutate(() => api<MeData>("/api/me/preferences", { method: "PATCH", body }), success);
    if (out) setMe(out);
  }

  async function block(source: string, on: boolean) {
    const out = await mutate(() => api("/api/me/block-source", { body: { source, on } }), on ? `Hidden signals from ${source}` : `Showing ${source} again`);
    if (out) setMe({ ...me, blockedSources: on ? [...new Set([...me.blockedSources, source])] : me.blockedSources.filter((s) => s !== source) });
  }

  const explorationLabel = exploration < 0.25 ? "Focused on my interests" : exploration < 0.6 ? "Balanced" : exploration < 0.85 ? "Broad" : "Maximum exploration";

  return (
    <div className="space-y-6">
      <Section title="Broaden my perspective" description="Controls how much of your feed comes from outside your stated interests: adjacent industries, strategically important signals and occasional surprises. Important strategic signals always appear.">
        <div className="max-w-md">
          <input
            type="range" min={0} max={1} step={0.05} value={exploration} aria-label="Feed diversity" aria-valuetext={explorationLabel}
            onChange={(e) => setExploration(Number(e.target.value))}
            onPointerUp={() => exploration !== me.preferences.explorationLevel && patch({ explorationLevel: exploration })}
            onKeyUp={() => exploration !== me.preferences.explorationLevel && patch({ explorationLevel: exploration })}
            className="w-full accent-[#059dc6]"
          />
          <div className="mt-1 flex justify-between text-xs text-muted"><span>Focused</span><span className="font-medium text-fg">{explorationLabel} · {Math.round(exploration * 100)}%</span><span>Broad</span></div>
        </div>
      </Section>

      <Section title="Automatic archive" description="What happens to a signal after you open its original source.">
        <div className="space-y-2" role="radiogroup" aria-label="Automatic archive">
          {ARCHIVE_MODES.map((m) => (
            <label key={m.value} className={cn("flex cursor-pointer gap-3 rounded-md border px-3 py-2.5", me.preferences.archiveMode === m.value ? "border-brand bg-brand-50/60 dark:bg-brand/10" : "border-border hover:bg-surface-2")}>
              <input type="radio" name="archive-mode" className="mt-1 accent-[#059dc6]" checked={me.preferences.archiveMode === m.value} onChange={() => patch({ archiveMode: m.value }, "Archive preference saved")} />
              <span>
                <span className="text-sm font-medium">{m.title}{m.value === "on_open" ? <span className="ml-1.5 text-xs font-normal text-muted">(default)</span> : null}</span>
                <span className="mt-0.5 block text-xs text-muted">{m.body}</span>
              </span>
            </label>
          ))}
        </div>
      </Section>

      <Section title="Display and notifications">
        <div className="max-w-lg space-y-3">
          <Toggle id="compact" label="Compact mode" hint="Denser cards with smaller thumbnails." checked={me.preferences.compactMode} onChange={(v) => patch({ compactMode: v })} />
          <Toggle id="n-briefing" label="Briefing notifications" hint="Show a notice when a new morning or evening briefing is ready." checked={me.preferences.notifications.briefing} onChange={(v) => patch({ notifications: { briefing: v } })} />
          <Toggle id="n-updates" label="Material update notifications" hint="Tell me when a signal I have read changes materially." checked={me.preferences.notifications.material_updates} onChange={(v) => patch({ notifications: { material_updates: v } })} />
        </div>
      </Section>

      <Section title="Blocked sources" description="Signals whose primary source is blocked never appear in your feed. Other people are not affected.">
        <div className="mb-3 flex flex-wrap gap-1.5">
          {me.blockedSources.length ? me.blockedSources.map((s) => (
            <span key={s} className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2 px-2.5 py-1 text-xs">
              <Ban className="size-3 text-muted" /> {s}
              <button onClick={() => block(s, false)} className="ml-0.5 text-muted hover:text-fg" aria-label={`Unblock ${s}`}><X className="size-3" /></button>
            </span>
          )) : <span className="text-xs text-muted">No blocked sources.</span>}
        </div>
        <div className="flex max-w-md gap-2">
          <Select value={blockPick} onChange={(e) => setBlockPick(e.target.value)} aria-label="Source to block" className="flex-1">
            <option value="">Choose a source…</option>
            {me.options.sources.filter((s) => !me.blockedSources.includes(s)).map((s) => <option key={s} value={s}>{s}</option>)}
          </Select>
          <Button variant="outline" disabled={!blockPick} onClick={async () => { await block(blockPick, true); setBlockPick(""); }}>Block</Button>
        </div>
      </Section>

      <Section title="Recommendations and reading history" description="Your reading history is private: it is never shown to other users or administrators.">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border px-3 py-3">
            <div className="max-w-md">
              <p className="text-sm font-medium">Reset recommendations</p>
              <p className="text-xs text-muted">Forget what Market Radar has learned from your behaviour. Keeps your follows, saved items and reading history.{me.preferences.recommendationsResetAt ? ` Last reset ${new Date(me.preferences.recommendationsResetAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}.` : ""}</p>
            </div>
            <ConfirmButton title="Reset recommendations?" description="Learned preferences are cleared. Explicit follows, saved signals and reading history are kept." confirmLabel="Reset"
              onConfirm={async () => { if (await mutate(() => api("/api/me/reset-recommendations", { body: {} }), "Recommendations reset")) await reload(); }}>
              <RotateCcw /> Reset
            </ConfirmButton>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-200 px-3 py-3 dark:border-red-500/30">
            <div className="max-w-md">
              <p className="text-sm font-medium">Clear reading history</p>
              <p className="text-xs text-muted">Removes your opened, read, archived and dismissed states and interaction history. Saved signals are kept. Archived signals return to your feed. This cannot be undone.</p>
            </div>
            <ConfirmButton destructive variant="outline" title="Clear your reading history?" description="Opened, read, archived and dismissed states and your interaction history are permanently deleted. Saved signals are kept." confirmLabel="Clear history"
              onConfirm={async () => { if (await mutate(() => api("/api/me/clear-history", { body: {} }), "Reading history cleared")) toast.message("Your feed will refresh on next load."); }}>
              <Eraser /> Clear history
            </ConfirmButton>
          </div>
        </div>
      </Section>
    </div>
  );
}

function Toggle({ id, label, hint, checked, onChange }: { id: string; label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <label htmlFor={id} className="cursor-pointer">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} label={label} />
    </div>
  );
}
