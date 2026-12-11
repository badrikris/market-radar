"use client";
import { useEffect, useState } from "react";
import { ExternalLink, Star } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/states";
import type { CompanyIntel, SignalRef, WatchlistCompany } from "@/lib/intel/queries";
import { humanise } from "@/lib/utils";
import { fmtDay, isHttp, Monogram, postJson, SectionHeader, SourceLink } from "./bits";

function Importance({ n }: { n: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`Strategic importance ${n} of 5`} title={`Strategic importance ${n}/5`}>
      {[1, 2, 3, 4, 5].map((i) => <Star key={i} className={i <= n ? "size-3 fill-brand text-brand" : "size-3 text-border"} aria-hidden />)}
    </span>
  );
}

function SignalGroup({ title, items, empty }: { title: string; items: SignalRef[]; empty: string }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      {items.length ? <ul className="space-y-1.5">{items.slice(0, 10).map((s) => <li key={s.id}><SourceLink signal={s} /></li>)}</ul> : <p className="text-sm text-muted">{empty}</p>}
    </div>
  );
}

function CompanySheet({ id, open, onOpenChange, onFollow }: { id: string | null; open: boolean; onOpenChange: (v: boolean) => void; onFollow: (name: string, on: boolean) => void }) {
  const [c, setC] = useState<CompanyIntel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open || !id) return;
    setC(null);
    setError(null);
    fetch(`/api/companies/${id}`).then(async (r) => (r.ok ? setC(await r.json()) : setError((await r.json().catch(() => ({}))).error ?? "Could not load company")));
  }, [open, id]);

  async function toggleFollow() {
    if (!c) return;
    setBusy(true);
    try {
      await postJson("/api/me/follow", { kind: "organisation", value: c.organisation.name, on: !c.following });
      setC({ ...c, following: !c.following });
      onFollow(c.organisation.name, !c.following);
      toast.success(c.following ? `Unfollowed ${c.organisation.name}` : `Following ${c.organisation.name}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent wide title={c?.organisation.name ?? "Company intelligence"} description={c ? humanise(c.organisation.org_type) : undefined}>
        {error ? <p className="text-sm text-red-600">{error}</p> : !c ? <div className="space-y-3"><Skeleton className="h-10" /><Skeleton className="h-48" /></div> : (
          <div className="space-y-7 pb-10">
            <div className="flex flex-wrap items-center gap-3">
              <Monogram name={c.organisation.name} logoUrl={c.organisation.logo_url} size={44} />
              <div className="space-y-1">
                <Importance n={c.organisation.strategic_importance} />
                {isHttp(c.organisation.website) ? <a href={c.organisation.website} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-xs text-brand-700 hover:underline dark:text-brand">{c.organisation.website.replace(/^https?:\/\//, "")}<ExternalLink className="size-3" /></a> : null}
              </div>
              <Button size="sm" variant={c.following ? "subtle" : "default"} className="ml-auto" disabled={busy} onClick={toggleFollow}>{c.following ? "Following" : "Follow"}</Button>
            </div>
            {c.organisation.notes ? <p className="text-sm text-muted">{c.organisation.notes}</p> : null}
            {c.themes.length ? <div className="flex flex-wrap gap-1.5">{c.themes.map((t) => <Badge key={t.slug}>{t.name} · {t.n}</Badge>)}</div> : null}

            <div>
              <h3 className="mb-2 text-sm font-semibold">Timeline (by event date)</h3>
              {c.timeline.length ? (
                <ol className="relative space-y-4 border-l border-border pl-4">
                  {c.timeline.slice(0, 25).map((s) => (
                    <li key={s.id}>
                      <span className="absolute -left-[5px] mt-1.5 size-2.5 rounded-full border-2 border-surface bg-brand" aria-hidden />
                      <p className="text-xs text-muted">{fmtDay(s.event_date ?? s.publication_date)} · {humanise(s.category)}</p>
                      <SourceLink signal={s} showMeta={false} className="font-medium" />
                      <p className="mt-0.5 text-sm text-muted">{s.factual_summary}</p>
                      <p className="text-xs text-muted">Source: {s.source_name}</p>
                    </li>
                  ))}
                </ol>
              ) : <p className="text-sm text-muted">No signals collected for this organisation yet.</p>}
            </div>
            <div className="grid gap-6 md:grid-cols-2">
              <SignalGroup title="Product developments" items={c.products} empty="None recorded." />
              <SignalGroup title="Financial signals" items={c.financial} empty="None recorded (financial, funding, acquisition, pricing)." />
              <SignalGroup title="Partnerships" items={c.partnerships} empty="None recorded." />
              <div>
                <h3 className="mb-2 text-sm font-semibold">Related opportunities</h3>
                {c.opportunities.length ? <ul className="space-y-1 text-sm">{c.opportunities.map((o) => <li key={o.id}>{o.name} <span className="text-xs capitalize text-muted">· {o.status} · level {o.evidence_level}</span></li>)}</ul> : <p className="text-sm text-muted">None linked.</p>}
              </div>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

export function CompanyWatchlist({ companies }: { companies: WatchlistCompany[] }) {
  const [list, setList] = useState(companies);
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <section aria-labelledby="watch-title">
      <SectionHeader id="watch-title" title="Company watchlist" kicker="Organisations you track" />
      {list.length === 0 ? (
        <p className="text-sm text-muted">No organisations on the watchlist. An administrator can add them in Operations.</p>
      ) : (
        <div className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2 xl:grid-cols-3">
          {list.map((c) => (
            <button key={c.id} onClick={() => setOpenId(c.id)} className="flex gap-3 bg-surface p-4 text-left hover:bg-surface-2 focus-visible:bg-surface-2">
              <Monogram name={c.name} logoUrl={c.logo_url} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate font-medium">{c.name}</p>
                  <Importance n={c.strategic_importance} />
                </div>
                {c.latest ? (
                  <p className="mt-1 line-clamp-2 text-sm">{c.latest.headline}<span className="ml-1 text-xs text-muted">· {fmtDay(c.latest.event_date ?? c.latest.publication_date)}</span></p>
                ) : <p className="mt-1 text-sm text-muted">No recent developments collected.</p>}
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {c.following ? <Badge variant="brand">Following</Badge> : null}
                  {c.themes.slice(0, 3).map((t) => <Badge key={t}>{humanise(t)}</Badge>)}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
      <CompanySheet id={openId} open={!!openId} onOpenChange={(v) => !v && setOpenId(null)} onFollow={(name, on) => setList((l) => l.map((x) => (x.name === name ? { ...x, following: on } : x)))} />
    </section>
  );
}
