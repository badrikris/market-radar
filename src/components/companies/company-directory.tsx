"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Building2, Star } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input, Select, Switch } from "@/components/ui/fields";
import { EmptyState } from "@/components/ui/states";
import { fmtDay, Monogram } from "@/components/intelligence/bits";
import type { CompanyListItem } from "@/lib/intel/companies";
import { humanise } from "@/lib/utils";

export function Importance({ n }: { n: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={`TNQ strategic importance ${n} of 5, set by an admin`} title={`TNQ strategic importance ${n}/5, set by an admin`}>
      {[1, 2, 3, 4, 5].map((i) => <Star key={i} className={i <= n ? "size-3 fill-brand text-brand" : "size-3 text-border"} aria-hidden />)}
    </span>
  );
}

type Sort = "activity" | "importance" | "name" | "latest";

const latestTime = (c: CompanyListItem) => {
  const d = c.latest?.event_date ?? c.latest?.publication_date;
  return d ? new Date(d).getTime() : 0;
};

/** Filterable list of every organisation; each row opens the full profile page. */
export function CompanyDirectory({ companies, labels, initialQ = "" }: { companies: CompanyListItem[]; labels: { themes: Record<string, string> }; initialQ?: string }) {
  const [q, setQ] = useState(initialQ);
  const [type, setType] = useState("all");
  const [watchOnly, setWatchOnly] = useState(false);
  const [sort, setSort] = useState<Sort>("activity");

  const types = useMemo(() => [...new Set(companies.map((c) => c.org_type))].sort(), [companies]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = companies.filter((c) => (type === "all" || c.org_type === type) && (!watchOnly || c.on_watchlist) && (!needle || c.name.toLowerCase().includes(needle)));
    const by: Record<Sort, (a: CompanyListItem, b: CompanyListItem) => number> = {
      activity: (a, b) => Number(b.on_watchlist) - Number(a.on_watchlist) || b.signals_90d - a.signals_90d || b.signals_total - a.signals_total || a.name.localeCompare(b.name),
      importance: (a, b) => b.strategic_importance - a.strategic_importance || a.name.localeCompare(b.name),
      name: (a, b) => a.name.localeCompare(b.name),
      latest: (a, b) => latestTime(b) - latestTime(a) || a.name.localeCompare(b.name),
    };
    return out.sort(by[sort]);
  }, [companies, q, type, watchOnly, sort]);

  if (!companies.length) {
    return (
      <EmptyState icon={<Building2 />} title="No organisations yet">
        An administrator can add organisations in Settings.
      </EmptyState>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="min-w-56 flex-1">
          <span className="sr-only">Search companies</span>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search companies" />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted">Type</span>
          <Select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="all">All types</option>
            {types.map((t) => <option key={t} value={t}>{humanise(t)}</option>)}
          </Select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted">Sort</span>
          <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="activity">Watchlist, then most active (90 days)</option>
            <option value="latest">Latest development</option>
            <option value="importance">Strategic importance</option>
            <option value="name">Name</option>
          </Select>
        </label>
        <span className="flex items-center gap-2 text-sm">
          <Switch id="watch-only" checked={watchOnly} onCheckedChange={setWatchOnly} label="Watchlist only" />
          <label htmlFor="watch-only" className="text-muted">Watchlist only</label>
        </span>
      </div>
      <p className="text-xs text-muted" aria-live="polite">{list.length} of {companies.length} organisations</p>
      {list.length === 0 ? <p className="text-sm text-muted">No organisations match these filters.</p> : (
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
          {list.map((c) => (
            <li key={c.id}>
              <Link href={`/companies/${c.slug}`} className="flex gap-3 bg-surface p-4 hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand">
                <Monogram name={c.name} logoUrl={c.logo_url} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <p className="font-medium">{c.name}</p>
                    <span className="text-xs text-muted">{humanise(c.org_type)}</span>
                    <Importance n={c.strategic_importance} />
                    <span className="ml-auto text-xs text-muted">{c.signals_90d} in 90 days · {c.signals_total} total</span>
                  </div>
                  {c.latest ? (
                    <p className="mt-1 line-clamp-1 text-sm">{c.latest.headline}<span className="ml-1 text-xs text-muted">· {c.latest.source_name} · {fmtDay(c.latest.event_date ?? c.latest.publication_date)}</span></p>
                  ) : <p className="mt-1 text-sm text-muted">No developments collected yet.</p>}
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {c.on_watchlist ? <Badge variant="outline">Watchlist</Badge> : null}
                    {c.discovered ? <Badge variant="warning" title="Added automatically from collected news">Discovered</Badge> : null}
                    {c.following ? <Badge variant="brand">Following</Badge> : null}
                    {c.stages.map((s) => <Badge key={`s-${s}`} variant="outline" title="Value chain stage">{humanise(s)}</Badge>)}
                    {c.themes.map((t) => <Badge key={`t-${t}`} title="Theme">{labels.themes[t] ?? humanise(t)}</Badge>)}
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
