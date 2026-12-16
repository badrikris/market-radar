import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { AppShell } from "@/components/shell/app-shell";
import { Badge } from "@/components/ui/badge";
import { FollowButton } from "@/components/companies/follow-button";
import { Importance } from "@/components/companies/company-directory";
import { ActivityBars } from "@/components/companies/activity-bars";
import { fmtDay, isHttp, Monogram, SectionHeader, SourceLink } from "@/components/intelligence/bits";
import { getCurrentUser } from "@/lib/auth/current";
import { getDb } from "@/lib/db/client";
import { findSlugByAliasSlug, getCompanyProfile, SOURCE_LIMIT } from "@/lib/intel/companies";
import type { SignalRef } from "@/lib/intel/queries";
import { humanise } from "@/lib/utils";
import { THEMES } from "@/lib/config/taxonomy";

export const dynamic = "force-dynamic";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const name = /^[a-z0-9-]{1,120}$/.test(slug) ? (await (await getDb()).query<{ name: string }>("select name from organisations where slug = $1", [slug])).rows[0]?.name : undefined;
  return { title: name ? `${name} · Company profile` : "Company profile" };
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="bg-surface p-3">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-0.5 text-lg font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function SignalGroup({ title, items, empty }: { title: string; items: SignalRef[]; empty: string }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      {items.length ? <ul className="space-y-1.5">{items.slice(0, 8).map((s) => <li key={s.id}><SourceLink signal={s} /></li>)}</ul> : <p className="text-sm text-muted">{empty}</p>}
    </div>
  );
}

function Counts({ rows, empty }: { rows: { label: string; n: number }[]; empty: string }) {
  if (!rows.length) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ul className="space-y-1 text-sm">
      {rows.map((r) => <li key={r.label} className="flex justify-between gap-3"><span>{r.label}</span><span className="tabular-nums text-muted">{r.n}</span></li>)}
    </ul>
  );
}

export default async function CompanyProfilePage({ params }: { params: Params }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { slug } = await params;
  const db = await getDb();
  const c = await getCompanyProfile(db, user.id, slug);
  if (!c) {
    const moved = await findSlugByAliasSlug(db, slug);
    if (moved) redirect(`/companies/${moved}`);
    notFound();
  }
  // Lists show the source's own headline and the date it was reported.
  const original = new Map(c.timeline.map((s) => [s.id, s.original_headline]));
  const asReported = (list: SignalRef[]) => list.map((s) => ({ ...s, headline: original.get(s.id) || s.headline, event_date: null }));
  const o = c.organisation;

  return (
    <AppShell>
      <article className="mx-auto max-w-5xl space-y-10 pb-24">
        <div className="space-y-4">
          <Link href="/companies" className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="size-4" aria-hidden /> All companies</Link>
          <div className="flex flex-wrap items-start gap-4">
            <Monogram name={o.name} logoUrl={o.logo_url} size={56} />
            <div className="min-w-0 flex-1 space-y-1">
              <h1 className="text-2xl font-semibold tracking-tight">{o.name}</h1>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                <span>{humanise(o.org_type)}</span>
                <Importance n={o.strategic_importance} />
                {isHttp(o.website) ? <a href={o.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand-700 hover:underline dark:text-brand">{o.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}<ExternalLink className="size-3" aria-label="(opens in a new tab)" /></a> : null}
              </div>
              <div className="flex flex-wrap gap-1 pt-1">
                {o.on_watchlist ? <Badge variant="outline">Watchlist</Badge> : <Badge>Not on watchlist</Badge>}
                {o.discovered ? <Badge variant="warning" title="Added automatically from collected news">Discovered {o.discovered_at ? fmtDay(o.discovered_at) : ""}</Badge> : null}
              </div>
            </div>
            <FollowButton name={o.name} initial={c.following} />
          </div>
          {o.notes ? <p className="max-w-3xl text-sm leading-relaxed">{o.notes} <span className="text-xs text-muted">(admin note)</span></p> : null}
          {o.aliases.length ? <p className="text-xs text-muted">Also known as: {o.aliases.join(", ")}</p> : null}
        </div>

        <section aria-labelledby="glance">
          <SectionHeader id="glance" title="At a glance" kicker="From collected sources" />
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-5">
            <Stat label="Developments" value={c.stats.signals_total} />
            <Stat label="Last 90 days" value={c.stats.signals_90d} />
            <Stat label="Sources" value={c.stats.sources} />
            <Stat label="First seen" value={<span className="text-sm">{c.stats.first_seen ? fmtDay(c.stats.first_seen) : "None"}</span>} />
            <Stat label="Latest" value={<span className="text-sm">{c.stats.last_seen ? fmtDay(c.stats.last_seen) : "None"}</span>} />
          </div>
          <div className="mt-5">
            <h3 className="mb-2 text-sm font-semibold">Developments per month, last 12 months</h3>
            <ActivityBars months={c.activity} />
          </div>
        </section>

        <section aria-labelledby="where" className="grid gap-8 md:grid-cols-3">
          <div>
            <SectionHeader id="where" title="Topics in its news" kicker="Feed tags on signals about it" />
            <Counts rows={c.stages.map((s) => ({ label: humanise(s.stage), n: s.n }))} empty="No value chain stages tagged yet." />
          </div>
          <div>
            <SectionHeader id="cats" title="Types of development" />
            <Counts rows={c.categories.map((s) => ({ label: humanise(s.category), n: s.n }))} empty="None recorded." />
          </div>
          <div>
            <SectionHeader id="themes" title="Themes" />
            <Counts rows={c.themes.map((t) => ({ label: t.name !== t.slug ? t.name : THEMES[t.slug]?.name ?? humanise(t.slug), n: t.n }))} empty="No themes tagged yet." />
          </div>
        </section>

        <section aria-labelledby="timeline">
          <SectionHeader id="timeline" title="Timeline" kicker="By date reported, newest first. Headlines are the source's own." />
          {c.timeline.length ? (
            <ol className="relative space-y-4 border-l border-border pl-4">
              {c.timeline.slice(0, 30).map((s) => (
                <li key={s.id}>
                  <span className="absolute -left-[5px] mt-1.5 size-2.5 rounded-full border-2 border-surface bg-brand" aria-hidden />
                  <p className="text-xs text-muted">
                    Reported {fmtDay(s.publication_date)} · {humanise(s.category)}
                    {s.event_date && s.publication_date && s.event_date.slice(0, 10) !== s.publication_date.slice(0, 10) ? ` · Event date ${fmtDay(s.event_date)}` : ""}
                  </p>
                  <SourceLink signal={{ ...s, headline: s.original_headline || s.headline }} showMeta={false} className="font-medium" />
                  <p className="mt-0.5 text-sm text-muted">{s.ai_written ? <span className="mr-1 text-[11px] font-medium uppercase tracking-wide">AI-written summary of the source:</span> : null}{s.factual_summary}</p>
                  <p className="text-xs text-muted">Source: {s.source_name}</p>
                </li>
              ))}
            </ol>
          ) : <p className="text-sm text-muted">No developments collected for this organisation yet. They appear after the next feed run picks up news that names it.</p>}
        </section>

        <section aria-labelledby="groups" className="grid gap-8 md:grid-cols-2">
          <h2 id="groups" className="sr-only">Developments by type</h2>
          <SignalGroup title="Product developments" items={asReported(c.products)} empty="None recorded." />
          <SignalGroup title="Financial signals" items={asReported(c.financial)} empty="None recorded (financial, funding, acquisition, pricing)." />
          <SignalGroup title="Partnerships" items={asReported(c.partnerships)} empty="None recorded." />
          <div>
            <h3 className="mb-2 text-sm font-semibold">Related opportunities</h3>
            {c.opportunities.length ? <ul className="space-y-1 text-sm">{c.opportunities.map((x) => <li key={x.id}>{x.name} <span className="text-xs capitalize text-muted">· {x.status} · level {x.evidence_level}</span></li>)}</ul> : <p className="text-sm text-muted">None linked.</p>}
          </div>
        </section>

        <section aria-labelledby="srcs">
          <SectionHeader id="srcs" title="Sources reporting on this company" />
          {c.sources.length ? (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-muted"><th className="py-1 font-medium">Source</th><th className="py-1 text-right font-medium">Developments</th><th className="py-1 text-right font-medium">Latest</th></tr></thead>
              <tbody className="divide-y divide-border">
                {c.sources.map((s) => <tr key={s.source_name}><td className="py-1.5">{s.source_name}</td><td className="py-1.5 text-right tabular-nums">{s.n}</td><td className="py-1.5 text-right text-muted">{fmtDay(s.latest)}</td></tr>)}
              </tbody>
            </table>
          ) : <p className="text-sm text-muted">No sources yet.</p>}
          {c.stats.sources > c.sources.length && c.sources.length === SOURCE_LIMIT ? <p className="mt-2 text-xs text-muted">Top {c.sources.length} of {c.stats.sources} sources, by number of developments.</p> : null}
        </section>
      </article>
    </AppShell>
  );
}
