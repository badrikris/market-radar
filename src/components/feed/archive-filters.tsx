"use client";
import { useEffect, useState } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { SIGNAL_CATEGORIES, VALUE_CHAIN_STAGES } from "@/lib/config/taxonomy";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/fields";
import { humanise } from "@/lib/utils";
import { api } from "./client";

export interface ArchiveFilterValues {
  q?: string;
  organisation?: string;
  source?: string;
  category?: string;
  theme?: string;
  technology?: string;
  stage?: string;
  status?: string;
  saved?: string;
  publishedFrom?: string;
  publishedTo?: string;
  discoveredFrom?: string;
  discoveredTo?: string;
}

interface Options { organisations: { name: string }[]; themes: { slug: string; name: string }[]; technologies: string[]; sources: string[] }

let optionsCache: Promise<Options | null> | null = null;
const loadOptions = () => (optionsCache ??= api<{ options: Options }>("/api/me").then((r) => r.options, () => null));

/** Converts filter values to API query parameters; dates (YYYY-MM-DD, local) become inclusive ISO bounds. */
export function filterParams(v: ArchiveFilterValues, p = new URLSearchParams()) {
  for (const [k, val] of Object.entries(v)) {
    if (!val) continue;
    if (/(From|To)$/.test(k)) p.set(k, new Date(`${val}T${k.endsWith("To") ? "23:59:59.999" : "00:00:00"}`).toISOString());
    else p.set(k, String(val));
  }
  return p;
}

/** Archive filters and full-text search. */
export function ArchiveFilters({ value, onChange }: { value: ArchiveFilterValues; onChange: (v: ArchiveFilterValues) => void }) {
  const [opts, setOpts] = useState<Options | null>(null);
  const [q, setQ] = useState(value.q ?? "");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    loadOptions().then(setOpts);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      if ((value.q ?? "") !== q.trim()) onChange({ ...value, q: q.trim() || undefined });
    }, 350);
    return () => clearTimeout(t);
  }, [q, value, onChange]);

  const set = (k: keyof ArchiveFilterValues, v: string) => onChange({ ...value, [k]: v || undefined });
  const dateVal = (d?: string) => d ?? "";
  const setDate = (k: keyof ArchiveFilterValues, d: string) => set(k, d);
  const activeCount = Object.entries(value).filter(([k, v]) => k !== "q" && v).length;

  const sel = (k: keyof ArchiveFilterValues, label: string, options: { value: string; label: string }[]) => (
    <label className="flex flex-col gap-1 text-xs text-muted">
      {label}
      <Select value={value[k] ?? ""} onChange={(e) => set(k, e.target.value)} className="h-8 w-full text-[13px] text-fg">
        <option value="">Any</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </Select>
    </label>
  );

  return (
    <div className="mb-2 border-b border-border pb-3">
      <div className="flex gap-2">
        <label className="relative flex-1">
          <span className="sr-only">Search archive</span>
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your archive" className="pl-8" />
        </label>
        <Button variant="outline" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="archive-filters">
          <SlidersHorizontal /> Filters{activeCount ? ` (${activeCount})` : ""}
        </Button>
        {activeCount || q ? (
          <Button variant="ghost" onClick={() => { setQ(""); onChange({}); }} aria-label="Clear filters"><X /></Button>
        ) : null}
      </div>
      {open ? (
        <div id="archive-filters" className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {sel("organisation", "Organisation", (opts?.organisations ?? []).map((o) => ({ value: o.name, label: o.name })))}
          {sel("source", "Source", (opts?.sources ?? []).map((s) => ({ value: s, label: s })))}
          {sel("category", "Category", Object.entries(SIGNAL_CATEGORIES).map(([k, v]) => ({ value: k, label: v.label })))}
          {sel("theme", "Theme", (opts?.themes ?? []).map((t) => ({ value: t.slug, label: t.name })))}
          {sel("technology", "Technology", (opts?.technologies ?? []).map((t) => ({ value: t, label: t })))}
          {sel("stage", "Value chain stage", Object.keys(VALUE_CHAIN_STAGES).map((k) => ({ value: k, label: humanise(k) })))}
          {sel("status", "Reading status", [{ value: "opened", label: "Opened" }, { value: "read", label: "Read" }, { value: "dismissed", label: "Hidden" }, { value: "unread", label: "Unread" }])}
          {sel("saved", "Saved", [{ value: "true", label: "Saved only" }])}
          <div />
          <label className="flex flex-col gap-1 text-xs text-muted">Published from<Input type="date" className="h-8 text-[13px]" value={dateVal(value.publishedFrom)} onChange={(e) => setDate("publishedFrom", e.target.value)} /></label>
          <label className="flex flex-col gap-1 text-xs text-muted">Published to<Input type="date" className="h-8 text-[13px]" value={dateVal(value.publishedTo)} onChange={(e) => setDate("publishedTo", e.target.value)} /></label>
          <div className="hidden sm:block" />
          <label className="flex flex-col gap-1 text-xs text-muted">Discovered from<Input type="date" className="h-8 text-[13px]" value={dateVal(value.discoveredFrom)} onChange={(e) => setDate("discoveredFrom", e.target.value)} /></label>
          <label className="flex flex-col gap-1 text-xs text-muted">Discovered to<Input type="date" className="h-8 text-[13px]" value={dateVal(value.discoveredTo)} onChange={(e) => setDate("discoveredTo", e.target.value)} /></label>
        </div>
      ) : null}
    </div>
  );
}
