"use client";
import { useCallback, useEffect, useState } from "react";
import { Bookmark, BookmarkCheck, ExternalLink, Link2, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Label, Select, Textarea } from "@/components/ui/fields";
import { Skeleton } from "@/components/ui/states";
import type { OpportunityDetail } from "@/lib/intel/opportunities";
import type { OpportunityStatus, SignalRef } from "@/lib/intel/queries";
import { cn, formatDateTime, humanise } from "@/lib/utils";
import { AiLabel, Bullets, EvidenceBadge, Field, fmtDay, isHttp, postJson, SourceLink } from "./bits";
import { CriticPanel } from "./insights-section";

export const STATUSES: OpportunityStatus[] = ["new", "exploring", "validating", "validated", "deferred", "rejected"];

export const DIMENSIONS: { key: string; label: string }[] = [
  { key: "problemSignificance", label: "Problem significance" },
  { key: "commercialPotential", label: "Commercial potential" },
  { key: "evidenceOfDemand", label: "Evidence of demand" },
  { key: "rightToWin", label: "Right to win" },
  { key: "strategicAlignment", label: "Strategic alignment" },
  { key: "whyNow", label: "Why now" },
];

const RISKS = ["value", "usability", "feasibility", "viability"] as const;
const RISK_HELP: Record<(typeof RISKS)[number], string> = {
  value: "Will customers want it?",
  usability: "Can they use it?",
  feasibility: "Can we build and deliver it?",
  viability: "Does it work for our business?",
};
const IMP = { high: 3, medium: 2, low: 1 } as const;
const EVI = { none: 0, weak: 1, moderate: 2, strong: 3 } as const;

function H({ children }: { children: React.ReactNode }) {
  return <h3 className="mb-2 mt-7 text-sm font-semibold first:mt-0">{children}</h3>;
}

export function OpportunitySheet({ id, open, onOpenChange, isAdmin, onChanged }: { id: string | null; open: boolean; onOpenChange: (v: boolean) => void; isAdmin: boolean; onChanged?: () => void }) {
  const [o, setO] = useState<OpportunityDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [users, setUsers] = useState<{ id: string; name: string }[]>([]);

  const load = useCallback(async () => {
    if (!id) return;
    setError(null);
    const r = await fetch(`/api/opportunities/${id}`);
    if (!r.ok) {
      setError((await r.json().catch(() => ({}))).error ?? "Could not load the opportunity");
      return;
    }
    setO(await r.json());
  }, [id]);

  useEffect(() => {
    if (open && id) {
      setO(null);
      load();
      fetch("/api/opportunities/assignees").then((r) => (r.ok ? r.json() : { users: [] })).then((j) => setUsers(j.users ?? []));
    }
  }, [open, id, load]);

  async function act(url: string, payload: unknown, success: string) {
    try {
      await postJson(`/api/opportunities/${id}${url}`, payload);
      toast.success(success);
      await load();
      onChanged?.();
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent wide title={o?.name ?? "Opportunity"} description={o ? `${humanise(o.opportunity_type)} · ${o.origin === "agent" ? "Proposed by the Opportunity Explorer agent" : "Created by a product manager"}` : undefined}>
        {error ? <p className="text-sm text-red-600">{error}</p> : !o ? (
          <div className="space-y-3"><Skeleton className="h-6 w-2/3" /><Skeleton className="h-24" /><Skeleton className="h-40" /></div>
        ) : (
          <OpportunityBody o={o} users={users} isAdmin={isAdmin} act={act} />
        )}
      </SheetContent>
    </Sheet>
  );
}

function OpportunityBody({ o, users, isAdmin, act }: { o: OpportunityDetail; users: { id: string; name: string }[]; isAdmin: boolean; act: (url: string, payload: unknown, success: string) => Promise<boolean> }) {
  const cp = o.commercial_potential ?? {};
  const assumptions = [...(o.assumptions ?? [])];
  const riskiest = assumptions.reduce<{ i: number; v: number }>((best, a, i) => {
    const v = (IMP[a.importance] ?? 1) * (3 - (EVI[a.evidence] ?? 0));
    return v > best.v ? { i, v } : best;
  }, { i: -1, v: 0 });
  const validationEvidence = o.evidence.filter((e) => e.kind === "customer_feedback" || e.kind === "commercial").length;

  return (
    <div className="pb-10">
      {/* Status bar */}
      <div className="flex flex-wrap items-center gap-2">
        <EvidenceBadge level={o.evidence_level} large />
        <Badge variant={o.status === "validated" ? "success" : o.status === "rejected" ? "danger" : "outline"} className="capitalize">{o.status}</Badge>
        {o.validated_at ? <span className="text-xs text-muted">Validated by {o.validated_by_name ?? "an administrator"} on {fmtDay(o.validated_at)}</span> : null}
        <Button size="sm" variant="outline" className="ml-auto" onClick={() => act("/save", { on: !o.saved }, o.saved ? "Removed from saved" : "Saved")}>
          {o.saved ? <BookmarkCheck className="text-brand" /> : <Bookmark />} {o.saved ? "Saved" : "Save"}
        </Button>
      </div>

      <Actions key={o.status} o={o} users={users} isAdmin={isAdmin} act={act} validationEvidence={validationEvidence} />

      <div className="mt-2 flex items-center gap-2"><AiLabel /><span className="text-xs text-muted">The brief below is a hypothesis unless the evidence level says otherwise.</span></div>

      <H>Customer problem</H>
      <p className="text-sm leading-relaxed">{o.customer_problem}</p>
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <Field label="Job to be done">{o.job_to_be_done}</Field>
        <Field label="Why now">{o.why_now}</Field>
        <Field label="Existing alternatives">{o.existing_alternatives}</Field>
        <Field label="Value proposition">{o.value_proposition}</Field>
      </div>

      <H>Potential customers and personas</H>
      {o.potential_customers?.length ? (
        <ul className="space-y-2 text-sm">
          {o.potential_customers.map((c, i) => (
            <li key={i}><span className="font-medium">{c.segment}</span>{c.organisations?.length ? <span className="text-muted"> · e.g. {c.organisations.join(", ")}</span> : null}{c.buyer_personas?.length ? <span className="block text-xs text-muted">Buyers: {c.buyer_personas.join(", ")}</span> : null}</li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted">Not yet identified.</p>}

      <H>Evidence of demand</H>
      {o.evidence_of_demand?.length ? (
        <ul className="space-y-2 text-sm">
          {o.evidence_of_demand.map((d, i) => {
            const s = d.signal_id ? o.signals.find((x) => x.id === d.signal_id) : null;
            return (
              <li key={i}>
                <Badge className="mr-1.5">{humanise(d.type)}</Badge>{d.description}
                {s ? <SourceLink signal={s} className="mt-0.5 text-xs" /> : <span className="ml-1 text-xs text-muted">(no linked source)</span>}
              </li>
            );
          })}
        </ul>
      ) : <p className="text-sm text-muted">No evidence of demand recorded. Article volume does not count.</p>}

      <H>Right to win</H>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-md border border-emerald-200 p-3 dark:border-emerald-500/30">
          <p className="mb-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">Confirmed capabilities</p>
          <Bullets items={o.right_to_win.confirmed} empty="None confirmed." />
        </div>
        <div className="rounded-md border border-dashed border-amber-300 p-3 dark:border-amber-500/40">
          <p className="mb-1 text-xs font-medium text-amber-700 dark:text-amber-400">Assumed advantages (unconfirmed)</p>
          <Bullets items={o.right_to_win.assumed} empty="None stated." />
        </div>
      </div>

      <H>Commercial models</H>
      <p className="text-sm">{o.commercial_models?.length ? o.commercial_models.map(humanise).join(", ") : <span className="text-muted">Not specified.</span>}</p>

      <H>Commercial potential</H>
      <div className="rounded-md border border-border bg-surface-2 p-3 text-sm">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">Estimate — unvalidated</p>
        <p className="mt-1">{cp.estimate ?? <span className="text-muted">No estimate: insufficient credible evidence.</span>}</p>
        <p className="mt-2 text-xs text-muted">Revenue type: {cp.revenue_type === "direct_technology" ? "Direct technology revenue" : cp.revenue_type === "services" ? "Services revenue" : cp.revenue_type === "mixed" ? "Mixed: technology and services" : "Unknown"}</p>
        {cp.assumptions?.length ? <div className="mt-2"><p className="text-xs font-medium">Assumptions</p><Bullets items={cp.assumptions} /></div> : null}
        {cp.calculation ? <div className="mt-2"><p className="text-xs font-medium">Calculation</p><p className="whitespace-pre-wrap font-mono text-xs">{cp.calculation}</p></div> : null}
      </div>

      <H>Risks</H>
      {o.risks?.length ? <ul className="space-y-1 text-sm">{o.risks.map((r, i) => <li key={i}><Badge className="mr-1.5 capitalize">{r.type}</Badge>{r.description}</li>)}</ul> : <p className="text-sm text-muted">None recorded.</p>}

      <H>Assumption map</H>
      <p className="mb-2 text-xs text-muted">Grouped by product risk. Importance × evidence: the riskiest assumption (high importance, weakest evidence) is highlighted and should be tested first.</p>
      {assumptions.length ? (
        <div className="grid gap-3 md:grid-cols-2">
          {RISKS.map((risk) => {
            const items = assumptions.map((a, i) => ({ a, i })).filter(({ a }) => a.risk === risk);
            return (
              <div key={risk} className="rounded-md border border-border p-3">
                <p className="text-xs font-semibold capitalize">{risk} risk <span className="font-normal text-muted">— {RISK_HELP[risk]}</span></p>
                {items.length ? (
                  <ul className="mt-2 space-y-2">
                    {items.map(({ a, i }) => (
                      <li key={i} className={cn("rounded p-2 text-sm", i === riskiest.i ? "bg-amber-50 ring-1 ring-amber-300 dark:bg-amber-500/10 dark:ring-amber-500/40" : "bg-surface-2")}>
                        {i === riskiest.i ? <span className="mb-1 block text-[11px] font-semibold uppercase text-amber-700 dark:text-amber-400">Riskiest assumption</span> : null}
                        {a.statement}
                        <span className="mt-1 block text-xs text-muted">Importance: {a.importance} · Evidence: {a.evidence}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-1 text-xs text-muted">None identified.</p>}
              </div>
            );
          })}
        </div>
      ) : <p className="text-sm text-muted">No assumptions mapped yet.</p>}

      <H>Validation plan</H>
      {o.validation_plan?.length ? (
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          {o.validation_plan.map((v, i) => <li key={i}><span className="font-medium">{v.activity}</span><span className="block text-xs text-muted">Tests: {v.tests_assumption} · Success signal: {v.success_signal}</span></li>)}
        </ol>
      ) : <p className="text-sm text-muted">No validation plan yet. Start with the riskiest assumption and a small, fast test.</p>}

      <H>Scores</H>
      <Scores o={o} act={act} />

      <H>Critic challenge</H>
      <CriticPanel challenge={o.critic} />

      <H>Linked signals</H>
      {o.signals.length ? <ul className="space-y-2">{o.signals.map((s) => <li key={s.id}><SourceLink signal={s} />{s.note ? <span className="block text-xs text-muted">Note: {s.note}{s.added_by_name ? ` — ${s.added_by_name}` : ""}</span> : null}</li>)}</ul> : <p className="text-sm text-muted">No linked signals.</p>}
      <LinkSignal act={act} />

      <H>Evidence and notes</H>
      {o.evidence.length ? (
        <ul className="space-y-2 text-sm">
          {o.evidence.map((e) => (
            <li key={e.id} className="rounded-md border border-border p-2.5">
              <div className="flex flex-wrap items-center gap-2"><Badge variant={e.kind === "customer_feedback" || e.kind === "commercial" ? "success" : "default"}>{humanise(e.kind)}</Badge><span className="font-medium">{e.title}</span></div>
              {e.content ? <p className="mt-1 whitespace-pre-wrap">{e.content}</p> : null}
              {isHttp(e.url) ? <a href={e.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 break-all text-xs text-brand-700 hover:underline dark:text-brand">{e.url}<ExternalLink className="size-3" /></a> : null}
              <p className="mt-1 text-xs text-muted">{e.added_by_name ?? "Unknown"} · {formatDateTime(e.created_at)} IST</p>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted">No evidence recorded yet.</p>}
      <AddEvidence act={act} />

      <H>Decision log</H>
      {o.decisions.length ? (
        <ul className="space-y-2 text-sm">
          {o.decisions.map((d) => (
            <li key={d.id} className="border-l-2 border-border pl-3">
              <p className="font-medium">{d.decision}</p>
              {d.rationale ? <p className="text-muted">{d.rationale}</p> : null}
              <p className="text-xs text-muted">{d.decided_by_name ?? "System"} · {formatDateTime(d.created_at)} IST</p>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted">No decisions recorded.</p>}
      <RecordDecision act={act} />
    </div>
  );
}

function Actions({ o, users, isAdmin, act, validationEvidence }: { o: OpportunityDetail; users: { id: string; name: string }[]; isAdmin: boolean; act: (url: string, payload: unknown, success: string) => Promise<boolean>; validationEvidence: number }) {
  const [status, setStatus] = useState<OpportunityStatus>(o.status);
  const [rationale, setRationale] = useState("");
  const canValidate = isAdmin && validationEvidence > 0;
  const lockedValidated = o.status === "validated" && !isAdmin;
  return (
    <div className="mt-4 grid gap-3 rounded-md border border-border p-3 md:grid-cols-[1fr_1fr]">
      <div className="space-y-1.5">
        <Label htmlFor="opp-owner" className="text-xs">Owner</Label>
        <Select id="opp-owner" className="w-full" value={o.owner_id ?? ""} onChange={(e) => act("/owner", { ownerId: e.target.value || null }, "Owner updated")}>
          <option value="">Unassigned</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="opp-status" className="text-xs">Status</Label>
        <div className="flex gap-2">
          <Select id="opp-status" className="flex-1" value={status} disabled={lockedValidated} onChange={(e) => setStatus(e.target.value as OpportunityStatus)}>
            {STATUSES.map((s) => <option key={s} value={s} disabled={s === "validated" && !canValidate && o.status !== "validated"}>{humanise(s)}{s === "validated" && !isAdmin ? " (administrator only)" : ""}</option>)}
          </Select>
        </div>
      </div>
      {status !== o.status ? (
        <div className="space-y-2 md:col-span-2">
          <Textarea aria-label="Rationale for status change" placeholder="Rationale (recorded in the decision log)" value={rationale} onChange={(e) => setRationale(e.target.value)} className="min-h-16" />
          {status === "validated" ? <p className="text-xs text-muted">Validation sets evidence level 4 and requires at least one customer feedback or commercial evidence item ({validationEvidence} recorded).</p> : null}
          <div className="flex gap-2">
            <Button size="sm" onClick={async () => { if (await act("/status", { status, rationale }, `Status set to ${humanise(status)}`)) setRationale(""); }}>Change status</Button>
            <Button size="sm" variant="ghost" onClick={() => setStatus(o.status)}>Cancel</Button>
          </div>
        </div>
      ) : null}
      {lockedValidated ? <p className="text-xs text-muted md:col-span-2">Only an administrator can change a validated opportunity.</p> : null}
    </div>
  );
}

function Scores({ o, act }: { o: OpportunityDetail; act: (url: string, payload: unknown, success: string) => Promise<boolean> }) {
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-6 text-sm">
        <div><p className="text-xs text-muted">Overall score</p><p className="text-lg font-semibold tabular-nums">{o.score == null ? "Withheld" : Math.round(o.score)}</p></div>
        <div><p className="text-xs text-muted">Evidence coverage</p><p className="text-lg font-semibold tabular-nums">{Math.round(o.evidence_coverage * 100)}%</p></div>
        {o.score == null ? <p className="max-w-xs self-center text-xs text-muted">The score is withheld below 50% evidence coverage. Unknown dimensions are never imputed.</p> : null}
      </div>
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-muted"><th className="py-1 font-medium">Dimension</th><th className="py-1 font-medium">Score (1–5)</th></tr></thead>
        <tbody>
          {DIMENSIONS.map((d) => {
            const v = o.scores?.[d.key] ?? null;
            return (
              <tr key={d.key} className="border-t border-border">
                <td className="py-1.5">{d.label}</td>
                <td className="py-1.5">
                  <Select aria-label={`${d.label} score`} className="h-8" value={v == null ? "" : String(v)} onChange={(e) => act("/scores", { dimension: d.key, value: e.target.value ? Number(e.target.value) : null }, `${d.label} updated`)}>
                    <option value="">Unknown</option>
                    {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                  </Select>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function LinkSignal({ act }: { act: (url: string, payload: unknown, success: string) => Promise<boolean> }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SignalRef[] | null>(null);
  const [busy, setBusy] = useState(false);
  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    setBusy(true);
    const r = await fetch(`/api/opportunities/signal-search?q=${encodeURIComponent(q.trim())}`);
    setBusy(false);
    setResults(r.ok ? (await r.json()).signals : []);
  }
  return (
    <div className="mt-3">
      <form onSubmit={search} className="flex gap-2">
        <Input aria-label="Search signals to link" placeholder="Search signals to link as evidence" value={q} onChange={(e) => setQ(e.target.value)} className="h-8" />
        <Button size="sm" variant="outline" type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Search />} Search</Button>
      </form>
      {results ? (
        results.length ? (
          <ul className="mt-2 space-y-1.5">
            {results.map((s) => (
              <li key={s.id} className="flex items-start justify-between gap-2">
                <SourceLink signal={s} />
                <Button size="sm" variant="ghost" onClick={async () => { if (await act("/signals", { signalId: s.id }, "Signal linked")) setResults(null); }}><Link2 /> Link</Button>
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-sm text-muted">No matching signals.</p>
      ) : null}
    </div>
  );
}

function AddEvidence({ act }: { act: (url: string, payload: unknown, success: string) => Promise<boolean> }) {
  const [kind, setKind] = useState("note");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [url, setUrl] = useState("");
  return (
    <form
      className="mt-3 grid gap-2 rounded-md border border-dashed border-border p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act("/evidence", { kind, title, content, url: url || null }, "Evidence added")) { setTitle(""); setContent(""); setUrl(""); }
      }}
    >
      <div className="flex flex-wrap gap-2">
        <Select aria-label="Evidence type" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="note">Note</option>
          <option value="customer_feedback">Customer feedback</option>
          <option value="commercial">Commercial evidence</option>
          <option value="link">Evidence link</option>
          <option value="document">Document reference</option>
        </Select>
        <Input required aria-label="Title" placeholder="Title (e.g. Interview with managing editor)" value={title} onChange={(e) => setTitle(e.target.value)} className="flex-1" />
      </div>
      <Textarea aria-label="Details" placeholder="What did you learn? Keep facts separate from your interpretation." value={content} onChange={(e) => setContent(e.target.value)} className="min-h-16" />
      <Input aria-label="Link (optional)" type="url" placeholder="https://… (optional)" value={url} onChange={(e) => setUrl(e.target.value)} required={kind === "link"} />
      <div><Button size="sm" type="submit">Add evidence</Button></div>
    </form>
  );
}

function RecordDecision({ act }: { act: (url: string, payload: unknown, success: string) => Promise<boolean> }) {
  const [decision, setDecision] = useState("");
  const [rationale, setRationale] = useState("");
  return (
    <form
      className="mt-3 grid gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await act("/decisions", { decision, rationale }, "Decision recorded")) { setDecision(""); setRationale(""); }
      }}
    >
      <Input required aria-label="Decision" placeholder="Decision (e.g. Run five editor interviews before scoping)" value={decision} onChange={(e) => setDecision(e.target.value)} />
      <Textarea required aria-label="Rationale" placeholder="Rationale" value={rationale} onChange={(e) => setRationale(e.target.value)} className="min-h-16" />
      <div><Button size="sm" variant="outline" type="submit">Record decision</Button></div>
    </form>
  );
}
