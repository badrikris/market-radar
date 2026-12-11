"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Bookmark, BookmarkCheck, LayoutGrid, List } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/fields";
import { Tip } from "@/components/ui/tooltip";
import type { OpportunitySummary } from "@/lib/intel/queries";
import { cn, humanise } from "@/lib/utils";
import { EvidenceBadge, SectionHeader } from "./bits";
import { OpportunitySheet, STATUSES } from "./opportunity-sheet";

const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b));

function OppCard({ o, onOpen }: { o: OpportunitySummary; onOpen: () => void }) {
  return (
    <button onClick={onOpen} className="group flex h-full flex-col rounded-lg border border-border bg-surface p-4 text-left hover:border-brand/60 focus-visible:border-brand">
      <div className="flex w-full items-start justify-between gap-2">
        <EvidenceBadge level={o.evidence_level} />
        <span className="flex items-center gap-1.5 text-xs text-muted">
          <span className="capitalize">{o.status}</span>
          {o.saved ? <BookmarkCheck className="size-3.5 text-brand" aria-label="Saved" /> : <Bookmark className="size-3.5 opacity-0 group-hover:opacity-40" aria-hidden />}
        </span>
      </div>
      <h3 className="mt-2 font-semibold leading-snug">{o.name}</h3>
      <p className="mt-1 line-clamp-3 text-sm text-muted">{o.customer_problem}</p>
      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-3 text-xs text-muted">
        <span>Score <strong className="text-fg tabular-nums">{o.score == null ? "Withheld" : Math.round(o.score)}</strong></span>
        <span>Coverage <strong className="text-fg tabular-nums">{Math.round(o.evidence_coverage * 100)}%</strong></span>
        <span>{o.signal_count} signal{o.signal_count === 1 ? "" : "s"}</span>
        <span>{humanise(o.opportunity_type)}</span>
        {o.owner_name ? <span>Owner: {o.owner_name}</span> : null}
      </div>
    </button>
  );
}

/** x = evidence of demand score, y = commercial potential score. Unknown values go to a separate lane, never imputed. */
function Matrix({ items, onOpen }: { items: OpportunitySummary[]; onOpen: (id: string) => void }) {
  const placed = items.filter((o) => o.scores?.evidenceOfDemand != null && o.scores?.commercialPotential != null);
  const unknown = items.filter((o) => !placed.includes(o));
  const cells = new Map<string, OpportunitySummary[]>();
  for (const o of placed) {
    const k = `${o.scores.evidenceOfDemand}-${o.scores.commercialPotential}`;
    cells.set(k, [...(cells.get(k) ?? []), o]);
  }
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
      <div>
        <div className="flex">
          <div className="flex w-6 items-center justify-center">
            <span className="-rotate-90 whitespace-nowrap text-xs text-muted">Commercial potential →</span>
          </div>
          <div className="grid flex-1 grid-cols-5 grid-rows-5 gap-px overflow-hidden rounded-md border border-border bg-border" role="grid" aria-label="Opportunity matrix: evidence of demand by commercial potential">
            {[5, 4, 3, 2, 1].map((y) =>
              [1, 2, 3, 4, 5].map((x) => {
                const here = cells.get(`${x}-${y}`) ?? [];
                return (
                  <div key={`${x}-${y}`} role="gridcell" aria-label={`Evidence ${x}, potential ${y}: ${here.length} opportunities`} className={cn("flex min-h-16 flex-wrap content-start gap-1 p-1.5", x >= 4 && y >= 4 ? "bg-brand-50/60 dark:bg-brand/10" : "bg-surface")}>
                    {here.map((o) => (
                      <Tip key={o.id} label={`${o.name} — evidence ${x}/5, potential ${y}/5`}>
                        <button onClick={() => onOpen(o.id)} className="max-w-full truncate rounded border border-border bg-surface-2 px-1.5 py-0.5 text-[11px] hover:border-brand">
                          {o.name}
                        </button>
                      </Tip>
                    ))}
                  </div>
                );
              }),
            )}
          </div>
        </div>
        <div className="ml-6 mt-1 grid grid-cols-5 text-center text-[11px] text-muted">{[1, 2, 3, 4, 5].map((n) => <span key={n}>{n}</span>)}</div>
        <p className="ml-6 text-center text-xs text-muted">Evidence of demand →</p>
      </div>
      <div className="rounded-md border border-dashed border-border p-3">
        <p className="text-sm font-medium">Insufficient evidence ({unknown.length})</p>
        <p className="mb-2 text-xs text-muted">Evidence of demand or commercial potential is unknown. These are not placed on the matrix and no value is imputed.</p>
        <ul className="space-y-1">
          {unknown.map((o) => (
            <li key={o.id}>
              <button onClick={() => onOpen(o.id)} className="text-left text-sm hover:text-brand">{o.name}</button>
              <span className="ml-1 text-xs text-muted">
                ({[o.scores?.evidenceOfDemand == null ? "demand unknown" : null, o.scores?.commercialPotential == null ? "potential unknown" : null].filter(Boolean).join(", ")})
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function OpportunityRadar({ opportunities, isAdmin }: { opportunities: OpportunitySummary[]; isAdmin: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<"cards" | "matrix">("cards");
  const [type, setType] = useState("");
  const [customer, setCustomer] = useState("");
  const [product, setProduct] = useState("");
  const [status, setStatus] = useState("active");
  const [openId, setOpenId] = useState<string | null>(null);

  const types = useMemo(() => uniq(opportunities.map((o) => o.opportunity_type)), [opportunities]);
  const customers = useMemo(() => uniq(opportunities.flatMap((o) => o.target_customers)), [opportunities]);
  const products = useMemo(() => uniq(opportunities.flatMap((o) => o.product_relevance)), [opportunities]);

  const filtered = opportunities.filter((o) =>
    (!type || o.opportunity_type === type) &&
    (!customer || o.target_customers.includes(customer)) &&
    (!product || o.product_relevance.includes(product)) &&
    (status === "" || (status === "active" ? !["rejected", "deferred"].includes(o.status) : status === "saved" ? o.saved : o.status === status)),
  );

  return (
    <section aria-labelledby="opps-title">
      <SectionHeader id="opps-title" title="Opportunity radar" kicker="Customer problems worth exploring">
        <div role="group" aria-label="View" className="flex rounded-md border border-border p-0.5">
          <button aria-pressed={mode === "cards"} onClick={() => setMode("cards")} className={cn("flex items-center gap-1 rounded px-2 py-1 text-xs", mode === "cards" ? "bg-surface-2 font-medium" : "text-muted")}><List className="size-3.5" /> Ranked</button>
          <button aria-pressed={mode === "matrix"} onClick={() => setMode("matrix")} className={cn("flex items-center gap-1 rounded px-2 py-1 text-xs", mode === "matrix" ? "bg-surface-2 font-medium" : "text-muted")}><LayoutGrid className="size-3.5" /> Matrix</button>
        </div>
      </SectionHeader>
      {opportunities.length === 0 ? (
        <p className="text-sm text-muted">No opportunities yet. They are proposed by the Opportunity Explorer agent when evidence supports them, or created by you from a signal with “Explore opportunity”.</p>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-2">
            <Select aria-label="Filter by type" value={type} onChange={(e) => setType(e.target.value)}><option value="">All types</option>{types.map((t) => <option key={t} value={t}>{humanise(t)}</option>)}</Select>
            <Select aria-label="Filter by customer" value={customer} onChange={(e) => setCustomer(e.target.value)}><option value="">All customers</option>{customers.map((t) => <option key={t} value={t}>{t}</option>)}</Select>
            <Select aria-label="Filter by product relevance" value={product} onChange={(e) => setProduct(e.target.value)}><option value="">All products</option>{products.map((t) => <option key={t} value={t}>{t}</option>)}</Select>
            <Select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="active">Active (not deferred/rejected)</option>
              <option value="">All statuses</option>
              <option value="saved">Saved by me</option>
              {STATUSES.map((s) => <option key={s} value={s}>{humanise(s)}</option>)}
            </Select>
            <span className="self-center text-xs text-muted">{filtered.length} of {opportunities.length}</span>
          </div>
          {filtered.length === 0 ? <p className="text-sm text-muted">No opportunities match these filters.</p> : mode === "cards" ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{filtered.map((o) => <OppCard key={o.id} o={o} onOpen={() => setOpenId(o.id)} />)}</div>
          ) : (
            <Matrix items={filtered} onOpen={setOpenId} />
          )}
          <p className="mt-3 flex items-center gap-1.5 text-xs text-muted"><Badge>Note</Badge>Ranking uses the evidence-weighted score; opportunities with less than 50% evidence coverage have no score and appear after scored ones.</p>
        </>
      )}
      <OpportunitySheet id={openId} open={!!openId} onOpenChange={(v) => !v && setOpenId(null)} isAdmin={isAdmin} onChanged={() => router.refresh()} />
    </section>
  );
}
