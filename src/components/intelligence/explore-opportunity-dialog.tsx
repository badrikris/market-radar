"use client";
import { useEffect, useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/fields";
import { Skeleton } from "@/components/ui/states";
import type { ExploreResult } from "@/lib/intel/explore";
import type { OpportunityBrief } from "@/lib/pipeline/schemas";
import type { OpportunitySummary } from "@/lib/intel/queries";
import { humanise } from "@/lib/utils";
import { AiLabel, Bullets, EvidenceBadge, Field, postJson, SourceLink } from "./bits";

type ExploreResponse = ExploreResult & { template: OpportunityBrief };

const TYPES: OpportunityBrief["opportunity_type"][] = ["new_product", "product_extension", "service", "data", "platform", "adjacent_market", "partnership"];
const RISKS = ["value", "usability", "feasibility", "viability"] as const;
const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

/**
 * "Explore opportunity" for one signal. Exploring never creates an opportunity; the user decides what to do with the draft.
 * Used by the Market Feed (import path and props are a contract).
 */
export function ExploreOpportunityDialog({ signalId, open, onOpenChange }: { signalId: string | null; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [data, setData] = useState<ExploreResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !signalId) return;
    let cancelled = false;
    setData(null);
    setError(null);
    postJson<ExploreResponse>("/api/opportunities/explore", { signalId })
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError((e as Error).message));
    return () => { cancelled = true; };
  }, [open, signalId]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Explore opportunity" description="Reason from the evidence before committing to anything. Nothing is created until you choose to." className="max-w-3xl">
        {error ? <p className="text-sm text-red-600">{error}</p> : !data ? (
          <div className="space-y-3" aria-busy="true">
            <p className="flex items-center gap-2 text-sm text-muted"><Loader2 className="size-4 animate-spin" /> Retrieving related signals and exploring the opportunity…</p>
            <Skeleton className="h-6 w-2/3" /><Skeleton className="h-28" /><Skeleton className="h-28" />
          </div>
        ) : (
          <ExploreBody data={data} onDone={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ExploreBody({ data, onDone }: { data: ExploreResponse; onDone: () => void }) {
  const a = data.analysis;
  const refs = new Map([data.signal, ...data.related].map((s) => [s.id, s]));
  return (
    <div className="space-y-6">
      <div className="rounded-md bg-surface-2 p-3">
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Signal</p>
        <SourceLink signal={data.signal} className="font-medium" />
        <p className="mt-1 text-sm text-muted">{data.signal.factual_summary}</p>
      </div>

      {!data.ai.configured ? (
        <div className="flex gap-2 rounded-md border border-amber-300 bg-amber-50/60 p-3 text-sm dark:border-amber-500/40 dark:bg-amber-500/5">
          <KeyRound className="mt-0.5 size-4 shrink-0 text-amber-700" aria-hidden />
          <div>
            <p className="font-medium">AI exploration requires configuration</p>
            <p className="text-muted">Missing: {data.ai.missing.join(", ")}. You can still review related signals and create an opportunity manually from the template below.</p>
          </div>
        </div>
      ) : data.error ? (
        <p className="rounded-md border border-red-300 p-3 text-sm text-red-700 dark:text-red-400">AI exploration failed: {data.error}. You can still use the manual template below.</p>
      ) : null}

      {a ? (
        <div className="space-y-4">
          <AiLabel />
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Potential customer segments"><Bullets items={a.customer_segments} empty="None identified." /></Field>
            <Field label="Problem hypotheses"><Bullets items={a.problem_hypotheses} empty="None identified." /></Field>
          </div>
          <Field label="Evidence of demand">
            {a.demand_evidence.length ? (
              <ul className="space-y-1.5">
                {a.demand_evidence.map((d, i) => {
                  const s = d.signal_id ? refs.get(d.signal_id) : null;
                  return <li key={i}>{d.description}{s ? <SourceLink signal={s} className="text-xs" /> : <span className="ml-1 text-xs text-muted">(no linked source)</span>}</li>;
                })}
              </ul>
            ) : <p className="text-muted">No evidence of demand found in the available signals.</p>}
          </Field>
          <Field label="Assumptions by product risk">
            <div className="grid gap-2 sm:grid-cols-2">
              {RISKS.map((r) => {
                const items = a.assumptions.filter((x) => x.risk === r);
                return (
                  <div key={r} className="rounded border border-border p-2">
                    <p className="text-xs font-semibold capitalize">{r}</p>
                    <Bullets items={items.map((x) => x.statement)} empty="None." />
                  </div>
                );
              })}
            </div>
          </Field>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Key uncertainties"><Bullets items={a.uncertainties} empty="None stated." /></Field>
            <Field label="Validation steps (riskiest first)"><Bullets items={a.validation_steps} empty="None stated." /></Field>
          </div>
        </div>
      ) : null}

      <div>
        <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted">Related historical signals</p>
        {data.related.length ? <ul className="space-y-1.5">{data.related.map((s) => <li key={s.id}><SourceLink signal={s} /></li>)}</ul> : <p className="text-sm text-muted">No related signals found.</p>}
      </div>

      <DraftForm signalId={data.signal.id} initial={a?.draft ?? data.template} fromAi={!!a} onDone={onDone} />
      <AddToExisting signalId={data.signal.id} onDone={onDone} />
      <NoteForm signalId={data.signal.id} kind="hypothesis" label="Save as a hypothesis" placeholder="State the hypothesis in your own words: who has the problem, and what would prove it." initial={a?.problem_hypotheses[0] ?? ""} />
      <NoteForm signalId={data.signal.id} kind="interpretation" label="Record my own interpretation" placeholder="What do you think this signal means? What would you investigate?" initial="" />
    </div>
  );
}

function DraftForm({ signalId, initial, fromAi, onDone }: { signalId: string; initial: OpportunityBrief; fromAi: boolean; onDone: () => void }) {
  const [d, setD] = useState<OpportunityBrief>(initial);
  const [customers, setCustomers] = useState(initial.target_customers.join(", "));
  const [products, setProducts] = useState(initial.product_relevance.join(", "));
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof OpportunityBrief>(k: K, v: OpportunityBrief[K]) => setD((x) => ({ ...x, [k]: v }));

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await postJson("/api/opportunities", { draft: { ...d, target_customers: list(customers), product_relevance: list(products) }, signalIds: [signalId] });
      toast.success("Opportunity created. It starts as a hypothesis until evidence is added.");
      onDone();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={create} className="space-y-3 rounded-md border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">{fromAi ? "Create an opportunity from the draft" : "Create an opportunity manually"}</p>
        {fromAi ? <span className="flex items-center gap-2"><EvidenceBadge level={d.evidence_level} /><AiLabel /></span> : null}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1"><Label htmlFor="ex-name" className="text-xs">Name</Label><Input id="ex-name" required value={d.name} onChange={(e) => set("name", e.target.value)} /></div>
        <div className="space-y-1">
          <Label htmlFor="ex-type" className="text-xs">Type</Label>
          <Select id="ex-type" className="w-full" value={d.opportunity_type} onChange={(e) => set("opportunity_type", e.target.value as OpportunityBrief["opportunity_type"])}>
            {TYPES.map((t) => <option key={t} value={t}>{humanise(t)}</option>)}
          </Select>
        </div>
      </div>
      <div className="space-y-1"><Label htmlFor="ex-problem" className="text-xs">Customer problem</Label><Textarea id="ex-problem" required value={d.customer_problem} onChange={(e) => set("customer_problem", e.target.value)} className="min-h-16" /></div>
      <div className="space-y-1"><Label htmlFor="ex-jtbd" className="text-xs">Job to be done</Label><Input id="ex-jtbd" placeholder="When <situation>, <customer> wants to <motivation>, so they can <outcome>." value={d.job_to_be_done} onChange={(e) => set("job_to_be_done", e.target.value)} /></div>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1"><Label htmlFor="ex-why" className="text-xs">Why now</Label><Textarea id="ex-why" value={d.why_now} onChange={(e) => set("why_now", e.target.value)} className="min-h-14" /></div>
        <div className="space-y-1"><Label htmlFor="ex-value" className="text-xs">Value proposition</Label><Textarea id="ex-value" value={d.value_proposition} onChange={(e) => set("value_proposition", e.target.value)} className="min-h-14" /></div>
        <div className="space-y-1"><Label htmlFor="ex-cust" className="text-xs">Target customers (comma-separated)</Label><Input id="ex-cust" value={customers} onChange={(e) => setCustomers(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="ex-prod" className="text-xs">Relevant products (comma-separated)</Label><Input id="ex-prod" value={products} onChange={(e) => setProducts(e.target.value)} /></div>
      </div>
      <p className="text-xs text-muted">Scores you have not assessed stay “Unknown”. You can add evidence, assumptions and decisions from the opportunity radar after creating it.</p>
      <Button type="submit" size="sm" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : null}Create opportunity</Button>
    </form>
  );
}

function AddToExisting({ signalId, onDone }: { signalId: string; onDone: () => void }) {
  const [opps, setOpps] = useState<OpportunitySummary[] | null>(null);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch("/api/opportunities").then((r) => (r.ok ? r.json() : { opportunities: [] })).then((j) => setOpps((j.opportunities ?? []).filter((o: OpportunitySummary) => o.status !== "rejected")));
  }, []);
  if (!opps?.length) return null;
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-md border border-border p-4">
      <div className="min-w-60 flex-1 space-y-1">
        <Label htmlFor="ex-existing" className="text-sm font-semibold">Add this signal to an existing opportunity</Label>
        <Select id="ex-existing" className="w-full" value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">Choose an opportunity…</option>
          {opps.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </Select>
      </div>
      <Button size="sm" variant="outline" disabled={!pick || busy} onClick={async () => {
        setBusy(true);
        try {
          await postJson(`/api/opportunities/${pick}/signals`, { signalId });
          toast.success("Signal added as evidence");
          onDone();
        } catch (e) {
          toast.error((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}>Add signal</Button>
    </div>
  );
}

function NoteForm({ signalId, kind, label, placeholder, initial }: { signalId: string; kind: "hypothesis" | "interpretation"; label: string; placeholder: string; initial: string }) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="space-y-2 rounded-md border border-border p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await postJson("/api/intelligence/notes", { kind, content: text, signalId });
          setSaved(true);
          toast.success(kind === "hypothesis" ? "Hypothesis saved" : "Interpretation saved");
        } catch (err) {
          toast.error((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Label htmlFor={`ex-${kind}`} className="text-sm font-semibold">{label}</Label>
      <Textarea id={`ex-${kind}`} placeholder={placeholder} value={text} onChange={(e) => { setText(e.target.value); setSaved(false); }} className="min-h-16" />
      <Button size="sm" variant="outline" type="submit" disabled={busy || !text.trim() || saved}>{saved ? "Saved" : "Save"}</Button>
    </form>
  );
}
