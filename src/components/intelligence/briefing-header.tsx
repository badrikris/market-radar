"use client";
import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, History } from "lucide-react";
import { Dropdown, DropdownContent, DropdownItem, DropdownLabel, DropdownTrigger } from "@/components/ui/dropdown";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { Briefing, BriefingListItem } from "@/lib/intel/queries";
import { cn, formatDateTime } from "@/lib/utils";
import { fmtDay, fmtLongDay } from "./bits";

const KIND_LABEL: Record<BriefingListItem["kind"], string> = { morning: "Morning briefing", evening: "Evening briefing", initial: "Initial scan", manual: "Manual run" };

const STATUS_LABEL: Record<Briefing["status"], { label: string; tone: "success" | "warning" | "default" | "danger" }> = {
  complete: { label: "Complete", tone: "success" },
  partial: { label: "Partial: some stages failed", tone: "warning" },
  ai_not_configured: { label: "Collection only: AI not configured", tone: "warning" },
  no_developments: { label: "No significant new developments", tone: "default" },
};

export function BriefingHeader({ briefing, briefings, lastSuccessAt, timezone }: { briefing: Briefing; briefings: BriefingListItem[]; lastSuccessAt: string | null; timezone: string }) {
  const router = useRouter();
  const dates = useMemo(() => [...new Set(briefings.map((b) => b.briefing_date))], [briefings]);
  const sameDay = briefings.filter((b) => b.briefing_date === briefing.briefing_date);
  const go = (id: string) => router.push(`/intelligence?briefing=${id}`);
  const pickDate = (date: string) => {
    const onDay = briefings.filter((b) => b.briefing_date === date);
    const pref = onDay.find((b) => b.kind === briefing.kind) ?? onDay[0];
    if (pref) go(pref.id);
  };
  const morning = sameDay.find((b) => b.kind === "morning" || b.kind === "initial");
  const evening = sameDay.find((b) => b.kind === "evening");
  const st = STATUS_LABEL[briefing.status];

  const stats = [
    { label: "Last successful run", value: lastSuccessAt ? `${formatDateTime(lastSuccessAt, timezone)} IST` : "None yet" },
    { label: "Sources reviewed", value: briefing.sources_reviewed.toLocaleString("en-GB") },
    { label: "New signals", value: briefing.new_signals.toLocaleString("en-GB") },
    { label: "Material updates", value: briefing.updated_signals.toLocaleString("en-GB") },
    { label: "Significant insights", value: briefing.significant_insights.toLocaleString("en-GB") },
  ];

  return (
    <section aria-labelledby="briefing-title" className="border-b border-border pb-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wider text-brand-700 dark:text-brand">Intelligence briefing · {KIND_LABEL[briefing.kind]}</p>
          <h1 id="briefing-title" className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">{fmtLongDay(briefing.briefing_date)}</h1>
          <div className="mt-2"><Badge variant={st.tone}>{st.label}</Badge></div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-sm">
            <CalendarDays className="size-4 text-muted" aria-hidden />
            <span className="sr-only">Briefing date</span>
            <select value={briefing.briefing_date} onChange={(e) => pickDate(e.target.value)} className="h-8 rounded-md border border-border bg-surface px-2 text-sm focus:border-brand focus:outline-none">
              {dates.map((d) => <option key={d} value={d}>{fmtDay(d, "UTC")}</option>)}
            </select>
          </label>
          <div role="group" aria-label="Morning or evening briefing" className="flex rounded-md border border-border p-0.5">
            {[{ b: morning, label: morning?.kind === "initial" ? "Initial" : "Morning" }, { b: evening, label: "Evening" }].map(({ b, label }) => (
              <button
                key={label}
                disabled={!b}
                aria-pressed={b?.id === briefing.id}
                onClick={() => b && go(b.id)}
                className={cn("rounded px-2.5 py-1 text-xs", b?.id === briefing.id ? "bg-brand text-white" : "text-muted hover:text-fg disabled:opacity-40 disabled:hover:text-muted")}
              >
                {label}
              </button>
            ))}
          </div>
          <Dropdown>
            <DropdownTrigger asChild>
              <Button size="sm" variant="outline"><History /> Previous briefings</Button>
            </DropdownTrigger>
            <DropdownContent className="max-h-80 overflow-y-auto">
              <DropdownLabel>{briefings.length} briefings</DropdownLabel>
              {briefings.map((b) => (
                <DropdownItem key={b.id} onSelect={() => go(b.id)} className={cn(b.id === briefing.id && "font-medium text-brand-700 dark:text-brand")}>
                  {fmtDay(b.briefing_date, "UTC")} · {KIND_LABEL[b.kind]}
                </DropdownItem>
              ))}
            </DropdownContent>
          </Dropdown>
        </div>
      </div>
      <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
        {stats.map((s) => (
          <div key={s.label}>
            <dt className="text-xs text-muted">{s.label}</dt>
            <dd className="mt-0.5 text-sm font-medium tabular-nums">{s.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
