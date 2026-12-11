"use client";
import { useState } from "react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { ThemeView } from "@/lib/intel/queries";
import { cn } from "@/lib/utils";
import { fmtDay, SectionHeader, SourceLink } from "./bits";

const weekLabel = (w: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(`${w}T12:00:00Z`));

function TrendChart({ theme }: { theme: ThemeView }) {
  const data = theme.weekly.map((w) => ({ ...w, label: weekLabel(w.week) }));
  return (
    <figure className="w-full">
      <div className="h-24 w-full" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }} barCategoryGap={2}>
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: "var(--muted)" }} interval={1} />
            <YAxis hide allowDecimals={false} domain={[0, (max: number) => Math.max(2, max)]} />
            <Tooltip
              cursor={{ fill: "currentColor", fillOpacity: 0.06 }}
              contentStyle={{ fontSize: 12, borderRadius: 6, background: "var(--surface)", border: "1px solid var(--border)", color: "inherit" }}
              formatter={(v) => [`${v} independent development${v === 1 ? "" : "s"}`, ""]}
              labelFormatter={(l) => `Week of ${l}`}
              separator=""
            />
            <Bar dataKey="developments" fill="#059dc6" radius={[4, 4, 0, 0]} minPointSize={0} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="mt-1 text-[11px] text-muted">Independent developments per week, last 8 weeks (by event date)</figcaption>
      <table className="sr-only">
        <caption>Independent developments per week for {theme.name}</caption>
        <tbody>{data.map((d) => <tr key={d.week}><th scope="row">Week of {d.label}</th><td>{d.developments}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}

function ThemeCard({ theme }: { theme: ThemeView }) {
  const [open, setOpen] = useState(false);
  return (
    <article className="grid gap-4 py-5 first:pt-0 md:grid-cols-[1fr_16rem]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold">{theme.name}</h3>
          <Badge variant={theme.status === "emerging" ? "brand" : "default"} className="capitalize">{theme.status}</Badge>
        </div>
        {theme.description ? <p className="mt-1 text-sm leading-relaxed">{theme.description}</p> : null}
        <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
          <div><dt className="text-xs text-muted">Independent developments</dt><dd className="font-medium tabular-nums">{theme.independent_developments}</dd></div>
          <div><dt className="text-xs text-muted">Supporting / contradicting</dt><dd className="font-medium tabular-nums">{theme.supporting_count} / {theme.contradicting_count}</dd></div>
          <div><dt className="text-xs text-muted">First seen</dt><dd>{fmtDay(theme.first_seen_at)}</dd></div>
          <div><dt className="text-xs text-muted">Latest development</dt><dd>{fmtDay(theme.last_seen_at)}</dd></div>
        </dl>
        {theme.organisations.length ? <p className="mt-2 text-sm"><span className="text-muted">Organisations involved: </span>{theme.organisations.slice(0, 10).join(", ")}{theme.organisations.length > 10 ? ` and ${theme.organisations.length - 10} more` : ""}</p> : null}
        {theme.recent_changes ? <p className="mt-2 text-sm"><span className="text-muted">Recent changes (AI interpretation): </span>{theme.recent_changes}</p> : null}
        {theme.commercial_implications ? <p className="mt-1 text-sm"><span className="text-muted">Commercial implications (AI interpretation): </span>{theme.commercial_implications}</p> : null}
        <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="mt-3 text-sm text-brand-700 hover:underline dark:text-brand">
          {open ? "Hide" : "Show"} supporting and contradictory signals
        </button>
        {open ? (
          <div className="mt-2 grid gap-4 md:grid-cols-2">
            <div>
              <p className="mb-1 text-xs font-medium text-muted">Supporting (latest {theme.supporting.length})</p>
              {theme.supporting.length ? <ul className="space-y-1.5">{theme.supporting.map((s) => <li key={s.id}><SourceLink signal={s} /></li>)}</ul> : <p className="text-sm text-muted">None.</p>}
            </div>
            <div>
              <p className="mb-1 text-xs font-medium text-muted">Contradictory</p>
              {theme.contradicting.length ? <ul className="space-y-1.5">{theme.contradicting.map((s) => <li key={s.id}><SourceLink signal={s} /></li>)}</ul> : <p className="text-sm text-muted">No contradictory signals recorded.</p>}
            </div>
          </div>
        ) : null}
      </div>
      <TrendChart theme={theme} />
    </article>
  );
}

export function ThemesSection({ themes }: { themes: ThemeView[] }) {
  return (
    <section aria-labelledby="themes-title">
      <SectionHeader id="themes-title" title="Emerging market themes" kicker="Tracked across independent developments" />
      <p className={cn("mb-4 flex items-start gap-2 rounded-md bg-surface-2 px-3 py-2 text-xs text-muted")}>
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        Article volume is not evidence of commercial demand. Counts show distinct market events, with syndicated and duplicate coverage merged.
      </p>
      {themes.length === 0 ? (
        <p className="text-sm text-muted">No themes yet. A theme appears once at least two independent developments share it.</p>
      ) : (
        <div className="divide-y divide-border">{themes.map((t) => <ThemeCard key={t.id} theme={t} />)}</div>
      )}
    </section>
  );
}
