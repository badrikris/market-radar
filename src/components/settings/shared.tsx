"use client";
import * as React from "react";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { CheckCircle2, Loader2, Plus, X, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/fields";
import { cn } from "@/lib/utils";

/** Client helpers shared by the settings and operations drawers. */

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function api<T = unknown>(url: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(url, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers: init.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const issue = j.issues?.[0] ? `${(j.issues[0].path ?? []).join(".")} ${j.issues[0].message}`.trim() : null;
    throw new ApiError(r.status, issue ? `${j.error ?? "Invalid request"}: ${issue}` : (j.error ?? `Request failed (${r.status})`));
  }
  return j as T;
}

/** Runs a mutation with a toast on failure; returns undefined if it failed. */
export async function mutate<T>(fn: () => Promise<T>, success?: string): Promise<T | undefined> {
  try {
    const out = await fn();
    if (success) toast.success(success);
    return out;
  } catch (e) {
    toast.error((e as Error).message);
    return undefined;
  }
}

export function useResource<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const reload = useCallback(async () => {
    if (!url) return;
    setLoading(true);
    try {
      setData(await api<T>(url));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [url]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, setData, error, loading, reload };
}

export function Section({ title, description, actions, children, className }: { title: string; description?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("border-b border-border pb-6 last:border-b-0", className)}>
      <div className="mb-3 flex items-start justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          {description ? <p className="mt-0.5 max-w-2xl text-sm text-muted">{description}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function Field({ label, hint, htmlFor, children, className }: { label: string; hint?: React.ReactNode; htmlFor?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="block text-sm font-medium">{label}</label>
      {children}
      {hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function LoadingBlock({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-10 text-sm text-muted" role="status">
      <Loader2 className="size-4 animate-spin" /> {label}…
    </div>
  );
}

export function ErrorBlock({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300" role="alert">
      {message}
      {onRetry ? <Button variant="link" size="sm" className="ml-2 h-auto" onClick={onRetry}>Retry</Button> : null}
    </div>
  );
}

/** Editable list of short strings (aliases, keywords, expertise, goals). */
export function TagInput({ value, onChange, placeholder, label, max = 60 }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string; label: string; max?: number }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const parts = draft.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    const next = [...value];
    for (const p of parts) if (!next.some((x) => x.toLowerCase() === p.toLowerCase())) next.push(p);
    onChange(next.slice(0, max));
    setDraft("");
  };
  return (
    <div className="rounded-md border border-border bg-surface p-1.5 focus-within:border-brand">
      <div className="flex flex-wrap gap-1">
        {value.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded bg-surface-2 px-2 py-0.5 text-xs">
            {v}
            <button type="button" onClick={() => onChange(value.filter((x) => x !== v))} className="text-muted hover:text-fg" aria-label={`Remove ${v}`}><X className="size-3" /></button>
          </span>
        ))}
        <input
          aria-label={label}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add();
            } else if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1));
          }}
          onBlur={() => draft.trim() && add()}
          placeholder={value.length ? "" : placeholder}
          className="min-w-32 flex-1 bg-transparent px-1 py-0.5 text-sm outline-none placeholder:text-muted"
        />
      </div>
    </div>
  );
}

/** Presence of environment variables, by name only. Values are never sent to the browser. */
export function EnvList({ vars, relevant }: { vars: { name: string; present: boolean; purpose: string }[]; relevant?: string[] }) {
  return (
    <ul className="divide-y divide-border rounded-md border border-border">
      {vars.map((v) => (
        <li key={v.name} className={cn("flex items-center gap-3 px-3 py-2 text-sm", relevant && !relevant.includes(v.name) && "opacity-60")}>
          {v.present ? <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-label="Set" /> : <XCircle className="size-4 shrink-0 text-muted" aria-label="Not set" />}
          <code className="font-mono text-xs">{v.name}</code>
          <span className="text-xs text-muted">{v.purpose}</span>
          <span className={cn("ml-auto text-xs", v.present ? "text-emerald-700 dark:text-emerald-400" : relevant?.includes(v.name) ? "font-medium text-amber-700 dark:text-amber-400" : "text-muted")}>
            {v.present ? "Set" : relevant?.includes(v.name) ? "Missing" : "Not set"}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** A button that asks for confirmation in a dialog before running an action. */
export function ConfirmButton({ children, title, description, confirmLabel, onConfirm, variant = "outline", size = "sm", destructive }: {
  children: React.ReactNode; title: string; description: string; confirmLabel: string; onConfirm: () => Promise<unknown> | void;
  variant?: "outline" | "ghost" | "subtle" | "destructive"; size?: "sm" | "default" | "icon"; destructive?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant={variant} size={size} onClick={() => setOpen(true)}>{children}</Button>
      <DialogContent title={title} description={description}>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            variant={destructive ? "destructive" : "default"}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
              } finally {
                setBusy(false);
                setOpen(false);
              }
            }}
          >
            {busy ? <Loader2 className="animate-spin" /> : null} {confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function SaveBar({ dirty, saving, onSave, onReset, note }: { dirty: boolean; saving: boolean; onSave: () => void; onReset: () => void; note?: React.ReactNode }) {
  return (
    <div className="sticky bottom-0 -mx-5 mt-6 flex items-center gap-2 border-t border-border bg-surface/95 px-5 py-3 backdrop-blur">
      <span className="text-xs text-muted">{note ?? (dirty ? "Unsaved changes" : "All changes saved")}</span>
      <div className="ml-auto flex gap-2">
        <Button variant="ghost" size="sm" onClick={onReset} disabled={!dirty || saving}>Discard</Button>
        <Button size="sm" onClick={onSave} disabled={!dirty || saving}>{saving ? <Loader2 className="animate-spin" /> : null} Save changes</Button>
      </div>
    </div>
  );
}

export function AddRow({ placeholder, onAdd, label }: { placeholder: string; onAdd: (v: string) => Promise<unknown>; label: string }) {
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!v.trim()) return;
        setBusy(true);
        await onAdd(v.trim());
        setBusy(false);
        setV("");
      }}
    >
      <Input value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} aria-label={label} />
      <Button type="submit" variant="outline" disabled={busy || !v.trim()}><Plus /> Add</Button>
    </form>
  );
}

// ───────────────────────── Admin settings context ─────────────────────────

export interface EnvVar { name: string; present: boolean; purpose: string }
export interface AdminSettingsView {
  settings: Record<string, unknown> & {
    org_context: { companyName: string; description: string; expertise: string[]; products: { name: string; description: string; keywords: string[] }[]; strategicGoals: string[] };
    schedule: { enabled: boolean; timezone: string; runs: { kind: "morning" | "evening"; time: string }[]; initialLookbackDays: number; graceHours: number; maxAttempts: number; runTimeoutMinutes: number };
    ai: { provider: "anthropic" | "openai" | "none"; models: { classification: string; summarisation: string; deepResearch: string; synthesis: string }; embeddingProvider: "openai" | "voyage" | "local"; embeddingModel: string };
    search: { provider: "tavily" | "brave" | "none"; queriesPerOrganisation: number };
    limits: Record<string, number>;
    signal_weights: Record<string, number>;
    opportunity_weights: Record<string, number>;
    ranking_weights: Record<string, number>;
    feed_mix: Record<string, number>;
    telegram: { enabled: boolean; maxHighlights: number; sendWhenEmpty: boolean };
    billing: { searchPriceUsd: { tavily: number; brave: number }; monthlyBudgetUsd: number };
  };
  updated: Record<string, { at: string; by: string | null }>;
  env: { ai: EnvVar[]; search: EnvVar[]; runtime: EnvVar[]; telegram: EnvVar[] };
  telegramStatus: { configured: boolean; missing: string[] };
  aiStatus: { provider: string; configured: boolean; missing: string[]; embedder: string; semanticEmbeddings: boolean };
  searchStatus: { provider: string; configured: boolean; missing: string[] };
  nextRunAt: string | null;
  schedulerMode: string;
}

interface Ctx {
  view: AdminSettingsView | null;
  error: string | null;
  reload: () => Promise<void>;
  save: (key: string, value: unknown) => Promise<boolean>;
}

const AdminSettingsContext = createContext<Ctx | null>(null);

export function AdminSettingsProvider({ enabled, children }: { enabled: boolean; children: React.ReactNode }) {
  const { data, error, reload } = useResource<AdminSettingsView>(enabled ? "/api/admin/settings" : null);
  const save = useCallback(async (key: string, value: unknown) => {
    const out = await mutate(() => api<{ value: unknown }>(`/api/admin/settings/${key}`, { method: "PUT", body: { value } }), "Settings saved");
    if (!out) return false;
    await reload();
    return true;
  }, [reload]);
  return <AdminSettingsContext.Provider value={{ view: data, error, reload, save }}>{children}</AdminSettingsContext.Provider>;
}

export function useAdminSettings() {
  const c = useContext(AdminSettingsContext);
  if (!c) throw new Error("useAdminSettings outside provider");
  return c;
}

/** Local draft of one setting with dirty tracking. */
export function useDraft<T>(source: T | undefined) {
  const [draft, setDraft] = useState<T | undefined>(source);
  const [base, setBase] = useState<string>(JSON.stringify(source));
  useEffect(() => {
    setDraft(source);
    setBase(JSON.stringify(source));
  }, [source]);
  return { draft, setDraft, dirty: JSON.stringify(draft) !== base, reset: () => setDraft(source) };
}
