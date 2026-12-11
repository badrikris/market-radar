import * as React from "react";
import { ExternalLink, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EVIDENCE_LEVELS } from "@/lib/intel/scoring";
import type { SignalRef } from "@/lib/intel/queries";
import { cn } from "@/lib/utils";

/** Small presentational pieces shared by the intelligence sections. Safe in server and client components. */

export const IST = "Asia/Kolkata";

export function fmtDay(iso: string | null | undefined, timeZone = IST) {
  if (!iso) return "Date unknown";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00Z`) : new Date(iso);
  return new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric", month: "short", year: "numeric" }).format(d);
}

export function fmtLongDay(iso: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(`${iso}T12:00:00Z`));
}

/** Links arrive pre-sanitised by the server (safeExternalHref); this is a second guard on the protocol. */
export function isHttp(href: string | null | undefined): href is string {
  return !!href && /^https?:\/\//i.test(href);
}

const LEVEL_TONE = { 1: "default", 2: "warning", 3: "brand", 4: "success" } as const;

export function EvidenceBadge({ level, className, large }: { level: number; className?: string; large?: boolean }) {
  const l = (Math.min(4, Math.max(1, level)) as 1 | 2 | 3 | 4);
  return (
    <Badge variant={LEVEL_TONE[l]} className={cn(large && "px-2 py-1 text-xs", className)} title={EVIDENCE_LEVELS[l].description}>
      Level {l} · {EVIDENCE_LEVELS[l].name}
    </Badge>
  );
}

export function ConfidenceBadge({ confidence }: { confidence: string }) {
  return <Badge variant="outline" className="capitalize">{confidence} confidence</Badge>;
}

export function AiLabel({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-muted", className)}>
      <Sparkles className="size-3" aria-hidden /> AI interpretation
    </span>
  );
}

export function SectionHeader({ id, title, kicker, children }: { id: string; title: string; kicker?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b border-border pb-2">
      <div>
        {kicker ? <p className="text-[11px] font-medium uppercase tracking-wider text-muted">{kicker}</p> : null}
        <h2 id={id} className="text-lg font-semibold tracking-tight">{title}</h2>
      </div>
      {children}
    </div>
  );
}

export function SourceLink({ signal, className, showMeta = true }: { signal: SignalRef; className?: string; showMeta?: boolean }) {
  const date = signal.event_date ?? signal.publication_date;
  return (
    <span className={cn("block text-sm", className)}>
      {isHttp(signal.source_url) ? (
        <a href={signal.source_url} target="_blank" rel="noopener noreferrer" className="group inline text-fg underline decoration-border underline-offset-2 hover:decoration-brand">
          {signal.headline}
          <ExternalLink className="ml-1 inline size-3 text-muted group-hover:text-brand" aria-label="(opens original source in a new tab)" />
        </a>
      ) : (
        <span>{signal.headline}</span>
      )}
      {showMeta ? <span className="ml-1.5 text-xs text-muted">{signal.source_name} · {fmtDay(date)}</span> : null}
    </span>
  );
}

export function SignalList({ ids, signals, empty = "No linked signals." }: { ids: string[]; signals: Record<string, SignalRef>; empty?: string }) {
  const list = ids.map((id) => signals[id]).filter(Boolean);
  if (!list.length) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ul className="space-y-1.5">
      {list.map((s) => <li key={s.id}><SourceLink signal={s} /></li>)}
    </ul>
  );
}

export function Monogram({ name, logoUrl, size = 36 }: { name: string; logoUrl?: string | null; size?: number }) {
  if (logoUrl && /^https:\/\//.test(logoUrl)) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logoUrl} alt="" width={size} height={size} referrerPolicy="no-referrer" className="shrink-0 rounded border border-border bg-white object-contain" style={{ width: size, height: size }} />;
  }
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  return (
    <span aria-hidden className="flex shrink-0 items-center justify-center rounded border border-border bg-surface-2 text-xs font-semibold text-muted" style={{ width: size, height: size }}>
      {initials || "?"}
    </span>
  );
}

export function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  if (children == null || children === "" || (Array.isArray(children) && children.length === 0)) return null;
  return (
    <div className={cn("space-y-0.5", className)}>
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted">{label}</p>
      <div className="text-sm leading-relaxed">{children}</div>
    </div>
  );
}

export function Bullets({ items, empty }: { items: (string | null | undefined)[] | undefined; empty?: string }) {
  const list = (items ?? []).filter((x): x is string => !!x && !!x.trim());
  if (!list.length) return empty ? <p className="text-sm text-muted">{empty}</p> : null;
  return <ul className="list-disc space-y-1 pl-4 text-sm leading-relaxed">{list.map((x, i) => <li key={i}>{x}</li>)}</ul>;
}

export async function postJson<T = unknown>(url: string, payload: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error ?? `Request failed (${r.status})`);
  return j as T;
}
