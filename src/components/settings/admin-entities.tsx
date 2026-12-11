"use client";
import { useState } from "react";
import { AlertTriangle, Check, CheckCircle2, Pencil, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input, Select, Switch, Textarea } from "@/components/ui/fields";
import { cn, humanise, timeAgo } from "@/lib/utils";
import { AddRow, api, ConfirmButton, ErrorBlock, Field, LoadingBlock, mutate, Section, TagInput, useResource } from "./shared";

// ───────────────────────── Organisations ─────────────────────────

interface Org {
  id: string; name: string; aliases: string[]; org_type: string; website: string | null; logo_url: string | null;
  strategic_importance: number; on_watchlist: boolean; discovered: boolean; discovered_at: string | null; notes: string | null;
}
const ORG_TYPES = ["publisher", "competitor", "technology_provider", "startup", "partner", "infrastructure", "society", "regulator", "other"];

export function OrganisationsTab() {
  const { data, error, reload } = useResource<{ organisations: Org[] }>("/api/admin/organisations");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Org | "new" | null>(null);
  if (error) return <ErrorBlock message={error} onRetry={reload} />;
  if (!data) return <LoadingBlock />;
  const discovered = data.organisations.filter((o) => o.discovered);
  const known = data.organisations.filter((o) => !o.discovered && (!q || `${o.name} ${o.aliases.join(" ")}`.toLowerCase().includes(q.toLowerCase())));

  return (
    <div className="space-y-6">
      {discovered.length ? (
        <Section title={`Discovered by agents (${discovered.length})`} description="Organisations the Scout found in recent coverage. Approve to add them to the watchlist, or remove them.">
          <ul className="divide-y divide-border rounded-md border border-border">
            {discovered.map((o) => (
              <li key={o.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="font-medium">{o.name}</span>
                <Badge>{humanise(o.org_type)}</Badge>
                {o.discovered_at ? <span className="text-xs text-muted">found {timeAgo(o.discovered_at)}</span> : null}
                <div className="ml-auto flex gap-1">
                  <Button size="sm" variant="outline" onClick={async () => { if (await mutate(() => api(`/api/admin/organisations/${o.id}`, { method: "PATCH", body: { approve: true } }), `${o.name} added to watchlist`)) reload(); }}><Check /> Approve</Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(o)} aria-label={`Edit ${o.name}`}><Pencil /></Button>
                  <Button size="sm" variant="ghost" onClick={async () => { if (await mutate(() => api(`/api/admin/organisations/${o.id}`, { method: "DELETE" }), "Removed")) reload(); }} aria-label={`Remove ${o.name}`}><Trash2 /></Button>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      <Section title="Organisation watchlist" description="Organisations the agents monitor. Strategic importance (1–5) feeds signal scoring." actions={<Button size="sm" onClick={() => setEditing("new")}><Plus /> Add organisation</Button>}>
        <label className="relative mb-3 block max-w-xs">
          <span className="sr-only">Filter organisations</span>
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter" className="pl-8" />
        </label>
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-left text-xs text-muted">
              <tr><th className="px-3 py-2 font-medium">Name</th><th className="px-3 py-2 font-medium">Type</th><th className="px-3 py-2 font-medium">Importance</th><th className="px-3 py-2 font-medium">Watching</th><th className="px-3 py-2" /></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {known.map((o) => (
                <tr key={o.id} className={cn(!o.on_watchlist && "text-muted")}>
                  <td className="px-3 py-2">
                    <span className="font-medium">{o.name}</span>
                    {o.aliases.length ? <span className="block max-w-xs truncate text-xs text-muted">{o.aliases.join(", ")}</span> : null}
                  </td>
                  <td className="px-3 py-2 text-xs">{humanise(o.org_type)}</td>
                  <td className="px-3 py-2 text-xs tabular-nums">{"●".repeat(o.strategic_importance)}<span className="text-border">{"●".repeat(5 - o.strategic_importance)}</span></td>
                  <td className="px-3 py-2">
                    <Switch checked={o.on_watchlist} label={`Watch ${o.name}`} onCheckedChange={async (v) => { if (await mutate(() => api(`/api/admin/organisations/${o.id}`, { method: "PATCH", body: { onWatchlist: v } }))) reload(); }} />
                  </td>
                  <td className="px-3 py-2 text-right"><Button size="icon" variant="ghost" onClick={() => setEditing(o)} aria-label={`Edit ${o.name}`}><Pencil /></Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <OrgDialog org={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />
    </div>
  );
}

function OrgDialog({ org, onClose, onSaved }: { org: Org | "new" | null; onClose: () => void; onSaved: () => void }) {
  const isNew = org === "new";
  const o = org && org !== "new" ? org : null;
  const [form, setForm] = useState(() => init(o));
  const [key, setKey] = useState<string | null>(null);
  const k = org === null ? null : isNew ? "new" : o!.id;
  if (k !== key) {
    setKey(k);
    setForm(init(o));
  }
  function init(x: Org | null) {
    return { name: x?.name ?? "", aliases: x?.aliases ?? [], orgType: x?.org_type ?? "other", website: x?.website ?? "", logoUrl: x?.logo_url ?? "", strategicImportance: x?.strategic_importance ?? 3, onWatchlist: x?.on_watchlist ?? true, notes: x?.notes ?? "" };
  }
  const logoBad = form.logoUrl && !/^https:\/\//i.test(form.logoUrl);
  async function save() {
    const out = await mutate(() => api(isNew ? "/api/admin/organisations" : `/api/admin/organisations/${o!.id}`, { method: isNew ? "POST" : "PATCH", body: { ...form, notes: form.notes || null } }), isNew ? "Organisation added" : "Organisation updated");
    if (out) onSaved();
  }
  return (
    <Dialog open={org !== null} onOpenChange={(v) => !v && onClose()}>
      <DialogContent title={isNew ? "Add organisation" : `Edit ${o?.name ?? ""}`} className="max-w-xl">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="org-name" className="sm:col-span-2"><Input id="org-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Aliases" hint="Product names, former names and abbreviations used to match coverage." className="sm:col-span-2"><TagInput label="Aliases" value={form.aliases} onChange={(aliases) => setForm({ ...form, aliases })} placeholder="Type and press Enter" /></Field>
          <Field label="Type" htmlFor="org-type"><Select id="org-type" className="w-full" value={form.orgType} onChange={(e) => setForm({ ...form, orgType: e.target.value })}>{ORG_TYPES.map((t) => <option key={t} value={t}>{humanise(t)}</option>)}</Select></Field>
          <Field label="Strategic importance" htmlFor="org-imp"><Select id="org-imp" className="w-full" value={form.strategicImportance} onChange={(e) => setForm({ ...form, strategicImportance: Number(e.target.value) })}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}{n === 5 ? " (highest)" : n === 1 ? " (lowest)" : ""}</option>)}</Select></Field>
          <Field label="Website" htmlFor="org-web"><Input id="org-web" type="url" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} placeholder="https://" /></Field>
          <Field label="Logo URL" htmlFor="org-logo" hint={logoBad ? <span className="text-red-600">Must be an https:// URL</span> : "Optional, https only."}><Input id="org-logo" type="url" value={form.logoUrl} onChange={(e) => setForm({ ...form, logoUrl: e.target.value })} placeholder="https://" aria-invalid={!!logoBad} /></Field>
          <Field label="Notes" htmlFor="org-notes" className="sm:col-span-2"><Textarea id="org-notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} /></Field>
          <div className="flex items-center gap-2 sm:col-span-2"><Switch id="org-watch" checked={form.onWatchlist} onCheckedChange={(v) => setForm({ ...form, onWatchlist: v })} label="On watchlist" /><label htmlFor="org-watch" className="text-sm">On watchlist</label></div>
        </div>
        <div className="mt-5 flex items-center gap-2">
          {!isNew && o ? (
            <ConfirmButton variant="ghost" destructive title={`Delete ${o.name}?`} description="The organisation is removed from the watchlist. Existing signals keep their text." confirmLabel="Delete"
              onConfirm={async () => { if (await mutate(() => api(`/api/admin/organisations/${o.id}`, { method: "DELETE" }), "Deleted")) onSaved(); }}>
              <Trash2 /> Delete
            </ConfirmButton>
          ) : null}
          <div className="ml-auto flex gap-2">
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button onClick={save} disabled={!form.name.trim() || !!logoBad}>{isNew ? "Add" : "Save"}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ───────────────────────── Watchlists ─────────────────────────

interface WatchItem { id: string; kind: "technology" | "keyword" | "theme"; value: string; active: boolean }

export function WatchlistsTab() {
  const { data, error, reload } = useResource<{ watchlists: WatchItem[] }>("/api/admin/watchlists");
  if (error) return <ErrorBlock message={error} onRetry={reload} />;
  if (!data) return <LoadingBlock />;
  const group = (kind: WatchItem["kind"]) => data.watchlists.filter((w) => w.kind === kind);
  const add = async (kind: WatchItem["kind"], value: string) => { if (await mutate(() => api("/api/admin/watchlists", { body: { kind, value, active: true } }), "Added")) reload(); };
  const block = (kind: WatchItem["kind"], title: string, description: string, placeholder: string) => (
    <Section title={title} description={description}>
      <div className="mb-3 max-w-md"><AddRow label={`Add ${kind}`} placeholder={placeholder} onAdd={(v) => add(kind, v)} /></div>
      <ul className="divide-y divide-border rounded-md border border-border">
        {group(kind).map((w) => (
          <li key={w.id} className="flex items-center gap-3 px-3 py-1.5 text-sm">
            <Switch checked={w.active} label={`Active: ${w.value}`} onCheckedChange={async (v) => { if (await mutate(() => api(`/api/admin/watchlists/${w.id}`, { method: "PATCH", body: { active: v } }))) reload(); }} />
            <span className={cn(!w.active && "text-muted line-through")}>{w.value}</span>
            <Button size="icon" variant="ghost" className="ml-auto" aria-label={`Delete ${w.value}`} onClick={async () => { if (await mutate(() => api(`/api/admin/watchlists/${w.id}`, { method: "DELETE" }))) reload(); }}><Trash2 /></Button>
          </li>
        ))}
        {!group(kind).length ? <li className="px-3 py-3 text-sm text-muted">Nothing here yet.</li> : null}
      </ul>
    </Section>
  );
  return (
    <div className="space-y-6">
      {block("technology", "Technology watchlist", "Technologies the agents track. Users can follow these in their personal interests.", "e.g. Multimodal models")}
      {block("keyword", "Keywords", "Phrases that raise relevance and steer web searches.", "e.g. paper mill detection")}
    </div>
  );
}

// ───────────────────────── Sources ─────────────────────────

interface Source {
  id: string; name: string; kind: string; url: string; homepage: string | null; category: string; reliability: string; active: boolean; discovered: boolean;
  fetch_interval_minutes: number; last_fetched_at: string | null; last_success_at: string | null; last_error: string | null; consecutive_failures: number;
}
const CATEGORIES = ["primary", "publishing", "technology", "startup", "community", "regulatory", "research", "adjacent", "product_management"];
const RELIABILITY = ["high", "medium", "low", "community"];

export function SourcesTab() {
  const { data, error, reload } = useResource<{ sources: Source[] }>("/api/admin/sources");
  const [editing, setEditing] = useState<Source | "new" | null>(null);
  if (error) return <ErrorBlock message={error} onRetry={reload} />;
  if (!data) return <LoadingBlock />;
  const discovered = data.sources.filter((s) => s.discovered && !s.active);
  const rest = data.sources.filter((s) => !(s.discovered && !s.active));
  const patch = async (id: string, body: Record<string, unknown>, msg?: string) => { if (await mutate(() => api(`/api/admin/sources/${id}`, { method: "PATCH", body }), msg)) reload(); };

  return (
    <div className="space-y-6">
      {discovered.length ? (
        <Section title={`Discovered sources (${discovered.length})`} description="Feeds the agents found. They are not fetched until approved.">
          <ul className="divide-y divide-border rounded-md border border-border">
            {discovered.map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="min-w-0"><span className="font-medium">{s.name}</span><span className="block truncate text-xs text-muted">{s.url}</span></span>
                <div className="ml-auto flex shrink-0 gap-1">
                  <Button size="sm" variant="outline" onClick={() => patch(s.id, { approve: true }, "Source approved")}><Check /> Approve</Button>
                  <Button size="sm" variant="ghost" aria-label={`Remove ${s.name}`} onClick={async () => { if (await mutate(() => api(`/api/admin/sources/${s.id}`, { method: "DELETE" }))) reload(); }}><Trash2 /></Button>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      <Section title="Sources and RSS feeds" description="One failing source never fails a run; failures are tracked here and in Operations." actions={<Button size="sm" onClick={() => setEditing("new")}><Plus /> Add source</Button>}>
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-left text-xs text-muted">
              <tr><th className="px-3 py-2 font-medium">Source</th><th className="px-3 py-2 font-medium">Category</th><th className="px-3 py-2 font-medium">Last success</th><th className="px-3 py-2 font-medium">Status</th><th className="px-3 py-2 font-medium">Active</th><th /></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rest.map((s) => (
                <tr key={s.id} className={cn(!s.active && "text-muted")}>
                  <td className="max-w-[260px] px-3 py-2">
                    <span className="font-medium">{s.name}</span> <Badge>{s.kind.toUpperCase()}</Badge>
                    <span className="block truncate text-xs text-muted" title={s.url}>{s.url}</span>
                  </td>
                  <td className="px-3 py-2 text-xs">{humanise(s.category)}<span className="block text-muted">{humanise(s.reliability)} reliability</span></td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs">{s.last_success_at ? timeAgo(s.last_success_at) : "Never"}</td>
                  <td className="px-3 py-2 text-xs">
                    {s.consecutive_failures > 0 ? (
                      <span className="flex items-start gap-1 text-amber-700 dark:text-amber-400" title={s.last_error ?? ""}>
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                        <span><span className="font-medium">{s.consecutive_failures} failure{s.consecutive_failures > 1 ? "s" : ""}</span><span className="block max-w-[200px] truncate">{s.last_error}</span></span>
                      </span>
                    ) : s.last_success_at ? <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="size-3.5" /> OK</span> : <span className="text-muted">Not fetched</span>}
                  </td>
                  <td className="px-3 py-2"><Switch checked={s.active} label={`Active: ${s.name}`} onCheckedChange={(v) => patch(s.id, { active: v })} /></td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    {s.consecutive_failures > 0 ? <Button size="icon" variant="ghost" aria-label="Reset failure count" title="Reset failure count" onClick={() => patch(s.id, { resetFailures: true }, "Failure count reset")}><RotateCcw /></Button> : null}
                    <Button size="icon" variant="ghost" aria-label={`Edit ${s.name}`} onClick={() => setEditing(s)}><Pencil /></Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <SourceDialog source={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />
    </div>
  );
}

function SourceDialog({ source, onClose, onSaved }: { source: Source | "new" | null; onClose: () => void; onSaved: () => void }) {
  const isNew = source === "new";
  const s = source && source !== "new" ? source : null;
  const init = (x: Source | null) => ({ name: x?.name ?? "", kind: (x?.kind === "web" ? "web" : "rss") as "rss" | "web", url: x?.url ?? "", homepage: x?.homepage ?? "", category: x?.category ?? "publishing", reliability: x?.reliability ?? "medium", active: x?.active ?? true, fetchIntervalMinutes: x?.fetch_interval_minutes ?? 360 });
  const [form, setForm] = useState(() => init(s));
  const [key, setKey] = useState<string | null>(null);
  const k = source === null ? null : isNew ? "new" : s!.id;
  if (k !== key) {
    setKey(k);
    setForm(init(s));
  }
  const urlLooksBad = form.url && !/^https?:\/\/[^/\s]+\.[^/\s]/i.test(form.url);
  async function save() {
    const out = await mutate(() => api(isNew ? "/api/admin/sources" : `/api/admin/sources/${s!.id}`, { method: isNew ? "POST" : "PATCH", body: form }), isNew ? "Source added" : "Source updated");
    if (out) onSaved();
  }
  return (
    <Dialog open={source !== null} onOpenChange={(v) => !v && onClose()}>
      <DialogContent title={isNew ? "Add source" : `Edit ${s?.name ?? ""}`} description="URLs are validated: public http(s) only, no credentials, internal hosts or private addresses." className="max-w-xl">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="src-name"><Input id="src-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Kind" htmlFor="src-kind"><Select id="src-kind" className="w-full" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as "rss" | "web" })}><option value="rss">RSS / Atom feed</option><option value="web">Web page</option></Select></Field>
          <Field label={form.kind === "rss" ? "Feed URL" : "Page URL"} htmlFor="src-url" className="sm:col-span-2" hint={urlLooksBad ? <span className="text-red-600">Enter a full public URL starting with https://</span> : undefined}>
            <Input id="src-url" type="url" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://example.org/feed" aria-invalid={!!urlLooksBad} />
          </Field>
          <Field label="Homepage" htmlFor="src-home" className="sm:col-span-2"><Input id="src-home" type="url" value={form.homepage} onChange={(e) => setForm({ ...form, homepage: e.target.value })} placeholder="https://" /></Field>
          <Field label="Category" htmlFor="src-cat"><Select id="src-cat" className="w-full" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{CATEGORIES.map((c) => <option key={c} value={c}>{humanise(c)}</option>)}</Select></Field>
          <Field label="Reliability" htmlFor="src-rel"><Select id="src-rel" className="w-full" value={form.reliability} onChange={(e) => setForm({ ...form, reliability: e.target.value })}>{RELIABILITY.map((c) => <option key={c} value={c}>{humanise(c)}</option>)}</Select></Field>
          <Field label="Fetch interval (minutes)" htmlFor="src-int"><Input id="src-int" type="number" min={30} max={10080} value={form.fetchIntervalMinutes} onChange={(e) => setForm({ ...form, fetchIntervalMinutes: Number(e.target.value) })} /></Field>
          <div className="flex items-end gap-2 pb-2"><Switch id="src-active" checked={form.active} onCheckedChange={(v) => setForm({ ...form, active: v })} label="Active" /><label htmlFor="src-active" className="text-sm">Active</label></div>
        </div>
        <div className="mt-5 flex items-center gap-2">
          {!isNew && s ? (
            <ConfirmButton variant="ghost" destructive title={`Delete ${s.name}?`} description="Articles already collected keep their source name; future runs no longer fetch this source." confirmLabel="Delete"
              onConfirm={async () => { if (await mutate(() => api(`/api/admin/sources/${s.id}`, { method: "DELETE" }), "Deleted")) onSaved(); }}>
              <Trash2 /> Delete
            </ConfirmButton>
          ) : null}
          <div className="ml-auto flex gap-2">
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button onClick={save} disabled={!form.name.trim() || !form.url.trim()}>{isNew ? "Add" : "Save"}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ───────────────────────── Users ─────────────────────────

interface UserRow { id: string; email: string; name: string; role: "admin" | "user"; created_at: string; last_seen_at: string | null }

export function UsersTab() {
  const { data, error, reload } = useResource<{ users: UserRow[]; currentUserId: string }>("/api/admin/users");
  if (error) return <ErrorBlock message={error} onRetry={reload} />;
  if (!data) return <LoadingBlock />;
  const admins = data.users.filter((u) => u.role === "admin").length;
  return (
    <Section title="Users" description="Administrators manage settings, sources and runs, and may validate opportunities. Reading history is private and is not visible here.">
      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full text-sm">
          <thead className="bg-surface-2 text-left text-xs text-muted"><tr><th className="px-3 py-2 font-medium">User</th><th className="px-3 py-2 font-medium">Joined</th><th className="px-3 py-2 font-medium">Last active</th><th className="px-3 py-2 font-medium">Role</th></tr></thead>
          <tbody className="divide-y divide-border">
            {data.users.map((u) => {
              const lastAdmin = u.role === "admin" && admins <= 1;
              return (
                <tr key={u.id}>
                  <td className="px-3 py-2"><span className="font-medium">{u.name || u.email}</span>{u.id === data.currentUserId ? <Badge variant="brand" className="ml-1.5">You</Badge> : null}<span className="block text-xs text-muted">{u.email}</span></td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs">{new Date(u.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs">{u.last_seen_at ? timeAgo(u.last_seen_at) : "—"}</td>
                  <td className="px-3 py-2">
                    <Select aria-label={`Role for ${u.email}`} value={u.role} disabled={lastAdmin} title={lastAdmin ? "At least one administrator is required" : undefined}
                      onChange={async (e) => { if (await mutate(() => api(`/api/admin/users/${u.id}`, { method: "PATCH", body: { role: e.target.value } }), "Role updated")) reload(); }}>
                      <option value="user">Standard user</option>
                      <option value="admin">Administrator</option>
                    </Select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {admins <= 1 ? <p className="mt-2 text-xs text-muted">The last administrator cannot be demoted. Promote another user first.</p> : null}
    </Section>
  );
}
