"use client";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, Info, Plus, Scale, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Select, Switch, Textarea } from "@/components/ui/fields";
import { normaliseWeights, weightSum, WEIGHT_TOLERANCE } from "@/lib/admin/weights";
import { cn, humanise } from "@/lib/utils";
import { api, EnvList, ErrorBlock, Field, LoadingBlock, SaveBar, Section, TagInput, useAdminSettings, useDraft, type AdminSettingsView } from "./shared";

function useSetting<K extends keyof AdminSettingsView["settings"]>(key: K) {
  const { view, error, reload, save } = useAdminSettings();
  const d = useDraft(view?.settings[key] as AdminSettingsView["settings"][K] | undefined);
  const [saving, setSaving] = useState(false);
  return {
    view, error, reload, ...d, saving,
    save: async () => {
      setSaving(true);
      await save(key as string, d.draft);
      setSaving(false);
    },
    updated: view?.updated[key as string],
  };
}

function Gate({ error, reload, ready, children }: { error: string | null; reload: () => void; ready: boolean; children: React.ReactNode }) {
  if (error) return <ErrorBlock message={error} onRetry={reload} />;
  if (!ready) return <LoadingBlock />;
  return <>{children}</>;
}

function UpdatedNote({ updated }: { updated?: { at: string; by: string | null } }) {
  if (!updated) return <>Using defaults</>;
  return <>Last changed {new Date(updated.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}{updated.by ? ` by ${updated.by}` : ""}</>;
}

// ───────────────────────── Organisation context ─────────────────────────

export function OrgContextTab() {
  const s = useSetting("org_context");
  const d = s.draft;
  return (
    <Gate error={s.error} reload={s.reload} ready={!!d}>
      {d ? (
        <div className="space-y-6">
          <Section title="Company" description="The agents use this context to judge relevance, right to win and strategic fit. Be specific: generic descriptions produce generic analysis.">
            <div className="space-y-4">
              <Field label="Company name" htmlFor="oc-name"><Input id="oc-name" value={d.companyName} onChange={(e) => s.setDraft({ ...d, companyName: e.target.value })} className="max-w-sm" /></Field>
              <Field label="Description" htmlFor="oc-desc"><Textarea id="oc-desc" rows={4} value={d.description} onChange={(e) => s.setDraft({ ...d, description: e.target.value })} /></Field>
              <Field label="Areas of expertise"><TagInput label="Expertise" value={d.expertise} onChange={(expertise) => s.setDraft({ ...d, expertise })} placeholder="Add an area and press Enter" /></Field>
              <Field label="Strategic goals"><TagInput label="Strategic goals" value={d.strategicGoals} onChange={(strategicGoals) => s.setDraft({ ...d, strategicGoals })} placeholder="Add a goal and press Enter" /></Field>
            </div>
          </Section>
          <Section title="Products" description="Users choose assigned products from this list. Keywords help match signals to products." actions={<Button size="sm" variant="outline" onClick={() => s.setDraft({ ...d, products: [...d.products, { name: "", description: "", keywords: [] }] })}><Plus /> Add product</Button>}>
            <div className="space-y-3">
              {d.products.map((p, i) => {
                const set = (patch: Partial<typeof p>) => s.setDraft({ ...d, products: d.products.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                return (
                  <div key={i} className="rounded-md border border-border p-3">
                    <div className="flex gap-2">
                      <Input aria-label="Product name" value={p.name} onChange={(e) => set({ name: e.target.value })} placeholder="Product name" className="max-w-xs font-medium" />
                      <Button size="icon" variant="ghost" className="ml-auto" aria-label={`Remove ${p.name || "product"}`} onClick={() => s.setDraft({ ...d, products: d.products.filter((_, j) => j !== i) })}><Trash2 /></Button>
                    </div>
                    <Textarea aria-label="Product description" className="mt-2 min-h-14" rows={2} value={p.description} onChange={(e) => set({ description: e.target.value })} placeholder="What it does, for whom" />
                    <div className="mt-2"><TagInput label={`Keywords for ${p.name}`} value={p.keywords} onChange={(keywords) => set({ keywords })} placeholder="Keywords" /></div>
                  </div>
                );
              })}
            </div>
          </Section>
          <SaveBar dirty={s.dirty} saving={s.saving} onSave={() => {
            if (d.products.some((p) => !p.name.trim())) return void toast.error("Every product needs a name");
            void s.save();
          }} onReset={s.reset} note={s.dirty ? undefined : <UpdatedNote updated={s.updated} />} />
        </div>
      ) : null}
    </Gate>
  );
}

// ───────────────────────── Schedule ─────────────────────────

const FALLBACK_TZ = ["Asia/Kolkata", "UTC", "Europe/London", "Europe/Amsterdam", "America/New_York", "America/Los_Angeles", "Asia/Singapore", "Australia/Sydney"];

export function ScheduleTab() {
  const s = useSetting("schedule");
  const d = s.draft;
  const zones = useMemo(() => {
    try {
      return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? FALLBACK_TZ;
    } catch {
      return FALLBACK_TZ;
    }
  }, []);
  const [preview, setPreview] = useState<{ valid: boolean; nextRunAt: string | null; kind?: string | null; issues?: string[] } | null>(null);
  useEffect(() => {
    if (!d) return;
    const t = setTimeout(async () => {
      try {
        setPreview(await api("/api/admin/schedule-preview", { body: { schedule: d } }));
      } catch (e) {
        setPreview({ valid: false, nextRunAt: null, issues: [(e as Error).message] });
      }
    }, 300);
    return () => clearTimeout(t);
  }, [d]);

  const fmt = (iso: string, tz: string) => {
    try {
      return new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZoneName: "short" }).format(new Date(iso));
    } catch {
      return new Date(iso).toISOString();
    }
  };
  const mode = s.view?.schedulerMode ?? "worker";

  return (
    <Gate error={s.error} reload={s.reload} ready={!!d}>
      {d ? (
        <div className="space-y-6">
          <Section title="Agent schedule" description="Runs every day, including weekends. Missed runs are caught up within the grace window; a slot that already succeeded never runs twice.">
            <div className="mb-4 flex items-center gap-3">
              <Switch id="sch-en" checked={d.enabled} onCheckedChange={(enabled) => s.setDraft({ ...d, enabled })} label="Scheduled runs enabled" />
              <label htmlFor="sch-en" className="text-sm font-medium">Scheduled runs {d.enabled ? "enabled" : "paused"}</label>
            </div>
            <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
              <Field label="Time zone" htmlFor="sch-tz" className="sm:col-span-2">
                <Input id="sch-tz" list="sch-tz-list" value={d.timezone} onChange={(e) => s.setDraft({ ...d, timezone: e.target.value })} className="max-w-sm" />
                <datalist id="sch-tz-list">{zones.map((z) => <option key={z} value={z} />)}</datalist>
              </Field>
              {(["morning", "evening"] as const).map((kind) => {
                const run = d.runs.find((r) => r.kind === kind);
                return (
                  <Field key={kind} label={`${humanise(kind)} run`} htmlFor={`sch-${kind}`}>
                    <div className="flex items-center gap-2">
                      <Switch checked={!!run} label={`${kind} run enabled`} onCheckedChange={(on) => {
                        const runs = on ? [...d.runs.filter((r) => r.kind !== kind), { kind, time: kind === "morning" ? "07:00" : "18:00" }] : d.runs.filter((r) => r.kind !== kind);
                        s.setDraft({ ...d, runs: runs.sort((a, b) => a.time.localeCompare(b.time)) });
                      }} />
                      <Input id={`sch-${kind}`} type="time" disabled={!run} value={run?.time ?? ""} className="w-32"
                        onChange={(e) => s.setDraft({ ...d, runs: d.runs.map((r) => (r.kind === kind ? { ...r, time: e.target.value.slice(0, 5) } : r)) })} />
                    </div>
                  </Field>
                );
              })}
              <Field label="Initial look-back (days)" htmlFor="sch-lb" hint="How far back the first run scans (1–90)."><Input id="sch-lb" type="number" min={1} max={90} value={d.initialLookbackDays} onChange={(e) => s.setDraft({ ...d, initialLookbackDays: Number(e.target.value) })} /></Field>
              <Field label="Grace window (hours)" htmlFor="sch-gr" hint="A missed run still starts if the scheduler wakes within this window (0–12)."><Input id="sch-gr" type="number" min={0} max={12} step={0.5} value={d.graceHours} onChange={(e) => s.setDraft({ ...d, graceHours: Number(e.target.value) })} /></Field>
              <Field label="Maximum attempts per slot" htmlFor="sch-ma" hint="Failed runs are retried up to this many times (1–5)."><Input id="sch-ma" type="number" min={1} max={5} value={d.maxAttempts} onChange={(e) => s.setDraft({ ...d, maxAttempts: Number(e.target.value) })} /></Field>
              <Field label="Run timeout (minutes)" htmlFor="sch-to" hint="A run stops processing new items after this (5–240)."><Input id="sch-to" type="number" min={5} max={240} value={d.runTimeoutMinutes} onChange={(e) => s.setDraft({ ...d, runTimeoutMinutes: Number(e.target.value) })} /></Field>
            </div>
            <div className={cn("mt-5 flex max-w-2xl items-start gap-2 rounded-md border px-3 py-2.5 text-sm", preview && !preview.valid ? "border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300" : "border-border bg-surface-2")}>
              {preview && !preview.valid ? <AlertTriangle className="mt-0.5 size-4 shrink-0" /> : <CalendarClock className="mt-0.5 size-4 shrink-0 text-muted" />}
              <span>
                {!preview ? "Calculating next run…" : !preview.valid ? (preview.issues ?? []).join("; ") : preview.nextRunAt ? <>Next run{s.dirty ? " with these settings" : ""}: <strong className="font-medium">{fmt(preview.nextRunAt, d.timezone)}</strong>{preview.kind ? ` (${preview.kind})` : ""}</> : "No run scheduled: scheduled runs are paused."}
              </span>
            </div>
          </Section>
          <Section title="How the schedule is executed">
            <p className="max-w-2xl text-sm text-muted">
              Current scheduler mode: <code className="rounded bg-surface-2 px-1 font-mono text-xs">{mode}</code>. In production run the background worker (<code className="font-mono text-xs">npm run worker</code>), or have an external scheduler call <code className="font-mono text-xs">/api/cron</code> every 5–15 minutes with the <code className="font-mono text-xs">CRON_SECRET</code> bearer token. All modes are safe together; a database lock prevents duplicate runs.
            </p>
          </Section>
          <SaveBar dirty={s.dirty} saving={s.saving} onSave={s.save} onReset={s.reset} note={s.dirty ? undefined : <UpdatedNote updated={s.updated} />} />
        </div>
      ) : null}
    </Gate>
  );
}

// ───────────────────────── AI provider ─────────────────────────

const MODEL_TASKS = [
  { key: "classification", label: "Classification", hint: "High volume, short prompts. A small fast model is enough." },
  { key: "summarisation", label: "Summarisation", hint: "Factual summaries and headlines." },
  { key: "deepResearch", label: "Deep research", hint: "Multi-source analysis of significant events." },
  { key: "synthesis", label: "Synthesis", hint: "Briefings, insights, threats and opportunities. Use the strongest model." },
] as const;

export function AiTab() {
  const s = useSetting("ai");
  const d = s.draft;
  const relevant = d ? [d.provider === "anthropic" ? "ANTHROPIC_API_KEY" : d.provider === "openai" ? "OPENAI_API_KEY" : "", d.embeddingProvider === "openai" ? "OPENAI_API_KEY" : d.embeddingProvider === "voyage" ? "VOYAGE_API_KEY" : ""].filter(Boolean) : [];
  const status = s.view?.aiStatus;
  return (
    <Gate error={s.error} reload={s.reload} ready={!!d && !!s.view}>
      {d && s.view ? (
        <div className="space-y-6">
          {status && !status.configured ? (
            <div className="flex max-w-2xl items-start gap-2 rounded-md border border-amber-300 bg-amber-50/60 px-3 py-2.5 text-sm dark:border-amber-500/30 dark:bg-amber-500/5">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
              <span>AI interpretation is not configured{status.missing.length ? <> — missing <code className="font-mono text-xs">{status.missing.join(", ")}</code></> : " (provider set to none)"}. Signals are still collected and classified with rules, but no AI summaries, insights or opportunities are generated.</span>
            </div>
          ) : null}
          <Section title="AI provider" description="Choose the language model provider and a model for each task.">
            <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
              <Field label="Provider" htmlFor="ai-prov">
                <Select id="ai-prov" className="w-full" value={d.provider} onChange={(e) => s.setDraft({ ...d, provider: e.target.value as typeof d.provider })}>
                  <option value="anthropic">Anthropic</option><option value="openai">OpenAI (or compatible)</option><option value="none">None (rules only)</option>
                </Select>
              </Field>
              <div />
              {MODEL_TASKS.map((t) => (
                <Field key={t.key} label={`${t.label} model`} htmlFor={`ai-${t.key}`} hint={t.hint}>
                  <Input id={`ai-${t.key}`} value={d.models[t.key]} disabled={d.provider === "none"} onChange={(e) => s.setDraft({ ...d, models: { ...d.models, [t.key]: e.target.value } })} className="font-mono text-xs" />
                </Field>
              ))}
            </div>
          </Section>
          <Section title="Embeddings" description="Used for duplicate detection and semantic search. The local option needs no key but is lexical, not semantic.">
            <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
              <Field label="Embedding provider" htmlFor="ai-emb">
                <Select id="ai-emb" className="w-full" value={d.embeddingProvider} onChange={(e) => s.setDraft({ ...d, embeddingProvider: e.target.value as typeof d.embeddingProvider })}>
                  <option value="local">Local (no key, lexical)</option><option value="openai">OpenAI</option><option value="voyage">Voyage AI</option>
                </Select>
              </Field>
              <Field label="Embedding model" htmlFor="ai-emb-model"><Input id="ai-emb-model" value={d.embeddingModel} disabled={d.embeddingProvider === "local"} onChange={(e) => s.setDraft({ ...d, embeddingModel: e.target.value })} className="font-mono text-xs" /></Field>
            </div>
            <p className="mt-2 text-xs text-muted">Active embedder: {status?.embedder}{status?.semanticEmbeddings ? " (semantic)" : " (lexical)"}</p>
          </Section>
          <Section title="API keys" description={<>Keys are set as environment variables on the server (for example in your hosting provider&apos;s secret settings or <code className="font-mono text-xs">.env.local</code>), never in the browser or database. Only whether each variable is present is shown here. Restart the app after changing them.</>}>
            <EnvList vars={s.view.env.ai} relevant={relevant} />
          </Section>
          <SaveBar dirty={s.dirty} saving={s.saving} onSave={s.save} onReset={s.reset} note={s.dirty ? undefined : <UpdatedNote updated={s.updated} />} />
        </div>
      ) : null}
    </Gate>
  );
}

// ───────────────────────── Search ─────────────────────────

export function SearchTab() {
  const s = useSetting("search");
  const d = s.draft;
  return (
    <Gate error={s.error} reload={s.reload} ready={!!d && !!s.view}>
      {d && s.view ? (
        <div className="space-y-6">
          {d.provider !== "none" && !s.view.searchStatus.configured && s.view.settings.search.provider === d.provider ? (
            <div className="flex max-w-2xl items-start gap-2 rounded-md border border-amber-300 bg-amber-50/60 px-3 py-2.5 text-sm dark:border-amber-500/30 dark:bg-amber-500/5">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
              <span>Web search is not configured — missing <code className="font-mono text-xs">{s.view.searchStatus.missing.join(", ")}</code>. Only RSS sources are collected.</span>
            </div>
          ) : null}
          <Section title="Web search" description="Search finds coverage of watchlist organisations beyond the RSS sources. Each query costs one API call; the per-run budget is in Cost & limits.">
            <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
              <Field label="Search provider" htmlFor="s-prov">
                <Select id="s-prov" className="w-full" value={d.provider} onChange={(e) => s.setDraft({ ...d, provider: e.target.value as typeof d.provider })}>
                  <option value="tavily">Tavily</option><option value="brave">Brave Search</option><option value="none">None (RSS only)</option>
                </Select>
              </Field>
              <Field label="Queries per organisation" htmlFor="s-q" hint="Per run, for watchlist organisations (0–5)."><Input id="s-q" type="number" min={0} max={5} value={d.queriesPerOrganisation} onChange={(e) => s.setDraft({ ...d, queriesPerOrganisation: Number(e.target.value) })} /></Field>
            </div>
          </Section>
          <Section title="API keys" description="Set as server environment variables. Only presence is shown.">
            <EnvList vars={s.view.env.search} relevant={[d.provider === "tavily" ? "TAVILY_API_KEY" : d.provider === "brave" ? "BRAVE_SEARCH_API_KEY" : ""]} />
          </Section>
          <Section title="Runtime configuration"><EnvList vars={s.view.env.runtime} /></Section>
          <SaveBar dirty={s.dirty} saving={s.saving} onSave={s.save} onReset={s.reset} note={s.dirty ? undefined : <UpdatedNote updated={s.updated} />} />
        </div>
      ) : null}
    </Gate>
  );
}

// ───────────────────────── Telegram ─────────────────────────

export function TelegramTab() {
  const s = useSetting("telegram");
  const d = s.draft;
  const [busy, setBusy] = useState<"test" | "latest" | null>(null);
  const status = s.view?.telegramStatus;
  const send = async (kind: "test" | "latest") => {
    setBusy(kind);
    try {
      const r = await api<{ highlights?: number }>(kind === "test" ? "/api/admin/telegram/test" : "/api/admin/telegram/send-latest", { method: "POST" });
      toast.success(kind === "test" ? "Test message sent" : `Sent ${r.highlights ?? 0} highlights`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <Gate error={s.error} reload={s.reload} ready={!!d && !!s.view}>
      {d && s.view ? (
        <div className="space-y-6">
          {status && !status.configured ? (
            <div className="flex max-w-2xl items-start gap-2 rounded-md border border-amber-300 bg-amber-50/60 px-3 py-2.5 text-sm dark:border-amber-500/30 dark:bg-amber-500/5">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
              <span>Telegram is not configured — missing <code className="font-mono text-xs">{status.missing.join(", ")}</code>. Highlights are not sent until both are set.</span>
            </div>
          ) : null}
          <Section title="Telegram highlights" description="After each run, the top signals of the new briefing are sent to one Telegram chat: headline, why it matters and a link to the source. Only stored, source-linked signals are sent. If a run finds fewer, fewer are sent.">
            <div className="mb-4 flex items-center gap-3">
              <Switch id="tg-en" checked={d.enabled} onCheckedChange={(enabled) => s.setDraft({ ...d, enabled })} label="Send highlights after each run" />
              <label htmlFor="tg-en" className="text-sm font-medium">Send highlights after each run</label>
            </div>
            <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
              <Field label="Highlights per briefing" htmlFor="tg-max" hint="At most this many (5–10).">
                <Input id="tg-max" type="number" min={5} max={10} value={d.maxHighlights} onChange={(e) => s.setDraft({ ...d, maxHighlights: Number(e.target.value) })} />
              </Field>
              <Field label="Runs with no highlights" htmlFor="tg-empty">
                <div className="flex items-center gap-2">
                  <Switch id="tg-empty" checked={d.sendWhenEmpty} onCheckedChange={(sendWhenEmpty) => s.setDraft({ ...d, sendWhenEmpty })} label="Send a no-developments note" />
                  <span className="text-sm text-muted">Send a short &quot;no new developments&quot; note</span>
                </div>
              </Field>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={!status?.configured || busy !== null} onClick={() => void send("test")}><Send /> {busy === "test" ? "Sending…" : "Send test message"}</Button>
              <Button size="sm" variant="outline" disabled={!status?.configured || busy !== null} onClick={() => void send("latest")}><Send /> {busy === "latest" ? "Sending…" : "Send latest briefing now"}</Button>
            </div>
          </Section>
          <Section title="Bot credentials" description={<>Create a bot with @BotFather, send it a message, then set <code className="font-mono text-xs">TELEGRAM_BOT_TOKEN</code> and <code className="font-mono text-xs">TELEGRAM_CHAT_ID</code> as server environment variables and restart the app. The token is never stored in the database or shown here; only whether each variable is present.</>}>
            <EnvList vars={s.view.env.telegram} relevant={["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"]} />
          </Section>
          <SaveBar dirty={s.dirty} saving={s.saving} onSave={() => {
            if (!(d.maxHighlights >= 5 && d.maxHighlights <= 10)) return void toast.error("Highlights per briefing must be between 5 and 10");
            void s.save();
          }} onReset={s.reset} note={s.dirty ? undefined : <UpdatedNote updated={s.updated} />} />
        </div>
      ) : null}
    </Gate>
  );
}

// ───────────────────────── Limits ─────────────────────────

const LIMIT_FIELDS: { key: string; label: string; hint: string; step?: number }[] = [
  { key: "maxCostUsdPerRun", label: "Maximum AI cost per run (USD)", hint: "AI stages stop when the estimated cost reaches this.", step: 0.5 },
  { key: "maxTokensPerRun", label: "Maximum AI tokens per run", hint: "Hard token budget across all agents." },
  { key: "maxDocumentsPerRun", label: "Maximum documents per run", hint: "Articles processed after deduplication." },
  { key: "maxSearchCallsPerRun", label: "Maximum search calls per run", hint: "Web search API calls." },
  { key: "maxDeepResearchPerRun", label: "Maximum deep-research tasks per run", hint: "Expensive multi-source analyses." },
  { key: "minRelevanceForFeed", label: "Minimum relevance for the feed (0–100)", hint: "Signals scoring below this are stored but not shown." },
  { key: "fetchTimeoutMs", label: "Fetch timeout (ms)", hint: "Per HTTP request." },
  { key: "perHostDelayMs", label: "Delay between requests to one host (ms)", hint: "Politeness towards publishers." },
];

export function LimitsTab() {
  const s = useSetting("limits");
  const d = s.draft;
  return (
    <Gate error={s.error} reload={s.reload} ready={!!d}>
      {d ? (
        <div>
          <Section title="Cost and processing limits" description="Budgets are enforced per run. When a limit is reached the run finishes what it has and records which stages were skipped.">
            <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
              {LIMIT_FIELDS.map((f) => (
                <Field key={f.key} label={f.label} hint={f.hint} htmlFor={`lim-${f.key}`}>
                  <Input id={`lim-${f.key}`} type="number" min={0} step={f.step ?? 1} value={d[f.key] ?? 0} onChange={(e) => s.setDraft({ ...d, [f.key]: Number(e.target.value) })} />
                </Field>
              ))}
            </div>
          </Section>
          <SaveBar dirty={s.dirty} saving={s.saving} onSave={s.save} onReset={s.reset} note={s.dirty ? undefined : <UpdatedNote updated={s.updated} />} />
          <BillingSettings />
        </div>
      ) : null}
    </Gate>
  );
}

function BillingSettings() {
  const s = useSetting("billing");
  const d = s.draft;
  if (!d) return null;
  const setPrice = (k: "tavily" | "brave", v: number) => s.setDraft({ ...d, searchPriceUsd: { ...d.searchPriceUsd, [k]: v } });
  return (
    <div className="mt-6">
      <Section title="Billing" description="Used for the cost figures in Billing & runs. The monthly budget covers AI and search together; when it is reached, runs still collect sources but skip AI stages until the next month.">
        <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
          <Field label="Monthly budget (USD)" hint="0 means no monthly budget." htmlFor="bill-monthly">
            <Input id="bill-monthly" type="number" min={0} step={1} value={d.monthlyBudgetUsd} onChange={(e) => s.setDraft({ ...d, monthlyBudgetUsd: Number(e.target.value) })} />
          </Field>
          <div />
          <Field label="Tavily price per search (USD)" hint="A basic search uses 1 credit. Pay-as-you-go is USD 0.008 per credit." htmlFor="bill-tavily">
            <Input id="bill-tavily" type="number" min={0} step={0.001} value={d.searchPriceUsd.tavily} onChange={(e) => setPrice("tavily", Number(e.target.value))} />
          </Field>
          <Field label="Brave price per search (USD)" hint="USD 5 per 1,000 requests is 0.005." htmlFor="bill-brave">
            <Input id="bill-brave" type="number" min={0} step={0.001} value={d.searchPriceUsd.brave} onChange={(e) => setPrice("brave", Number(e.target.value))} />
          </Field>
        </div>
      </Section>
      <SaveBar dirty={s.dirty} saving={s.saving} onSave={s.save} onReset={s.reset} note={s.dirty ? undefined : <UpdatedNote updated={s.updated} />} />
    </div>
  );
}

// ───────────────────────── Weights ─────────────────────────

const WEIGHT_GROUPS = [
  { key: "signal_weights", title: "Signal score", description: "How a signal's overall score combines its dimension scores." },
  { key: "opportunity_weights", title: "Opportunity score", description: "Weights for opportunity assessment dimensions. Unknown dimensions are excluded, not guessed." },
  { key: "ranking_weights", title: "Feed ranking", description: "How the personal feed balances personal relevance against strategic importance, recency and quality." },
  { key: "feed_mix", title: "Feed mix", description: "Target share of interest-matched, strategic, adjacent-market, product management practice and serendipitous signals at the default exploration level." },
] as const;

export function WeightsTab() {
  const { view, error, reload } = useAdminSettings();
  return (
    <Gate error={error} reload={reload} ready={!!view}>
      <div className="space-y-6">
        <p className="flex max-w-2xl items-start gap-2 text-sm text-muted"><Info className="mt-0.5 size-4 shrink-0" /> Each group must sum to 1. Use Normalise to scale your values proportionally. Changes apply to new scores; existing signals are rescored on their next update.</p>
        {WEIGHT_GROUPS.map((g) => <WeightGroup key={g.key} group={g} />)}
      </div>
    </Gate>
  );
}

function WeightGroup({ group }: { group: (typeof WEIGHT_GROUPS)[number] }) {
  const s = useSetting(group.key);
  const d = s.draft as Record<string, number> | undefined;
  if (!d) return null;
  const sum = weightSum(d);
  const ok = Math.abs(sum - 1) <= WEIGHT_TOLERANCE;
  const norm = normaliseWeights(d);
  return (
    <Section title={group.title} description={group.description}
      actions={<>
        <Button size="sm" variant="ghost" onClick={() => s.setDraft(norm)} disabled={ok && sum === 1}><Scale /> Normalise</Button>
        <Button size="sm" variant="ghost" onClick={s.reset} disabled={!s.dirty}>Discard</Button>
        <Button size="sm" onClick={s.save} disabled={!s.dirty || !ok || s.saving}>Save</Button>
      </>}>
      <div className="max-w-2xl overflow-hidden rounded-md border border-border">
        <table className="w-full text-sm">
          <thead className="bg-surface-2 text-left text-xs text-muted"><tr><th className="px-3 py-1.5 font-medium">Dimension</th><th className="px-3 py-1.5 font-medium">Weight</th><th className="px-3 py-1.5 font-medium">Normalised</th><th className="w-1/3 px-3 py-1.5" /></tr></thead>
          <tbody className="divide-y divide-border">
            {Object.entries(d).map(([k, v]) => (
              <tr key={k}>
                <td className="px-3 py-1.5">{humanise(k.replace(/([A-Z])/g, " $1").toLowerCase())}</td>
                <td className="px-3 py-1.5"><Input aria-label={`${k} weight`} type="number" min={0} max={1} step={0.01} value={v} onChange={(e) => s.setDraft({ ...d, [k]: Number(e.target.value) })} className="h-8 w-24" /></td>
                <td className="px-3 py-1.5 tabular-nums text-muted">{(norm[k] * 100).toFixed(1)}%</td>
                <td className="px-3 py-1.5"><div className="h-1.5 rounded-full bg-surface-2"><div className="h-1.5 rounded-full bg-brand" style={{ width: `${Math.min(100, norm[k] * 100)}%` }} /></div></td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="border-t border-border bg-surface-2 text-xs"><td className="px-3 py-1.5 font-medium">Sum</td><td className={cn("px-3 py-1.5 font-medium tabular-nums", ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600")}>{sum.toFixed(3)}</td><td colSpan={2} className="px-3 py-1.5 text-muted">{ok ? "Valid" : "Must be 1.000 (±0.02)"}</td></tr></tfoot>
        </table>
      </div>
      {!s.dirty && s.updated ? <p className="mt-1.5 text-xs text-muted"><UpdatedNote updated={s.updated} /></p> : null}
    </Section>
  );
}
