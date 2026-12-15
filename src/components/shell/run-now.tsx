"use client";
import { useEffect, useId, useState } from "react";
import * as P from "@radix-ui/react-popover";
import { ChevronDown, Loader2, Play } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/fields";
import { RUN_PIECES, type RunPieceId } from "@/lib/pipeline/pieces";

const STORAGE_KEY = "mr-run-pieces";

/** The default leaves the market feed off, so testing another piece never re-runs the feed by accident. */
const defaultSelection = (available: RunPieceId[]) => available.filter((id) => id !== "feed");

function savedSelection(available: RunPieceId[]): RunPieceId[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (Array.isArray(raw)) return available.filter((id) => raw.includes(id));
  } catch {
    // Ignore a corrupt value and use the default.
  }
  return defaultSelection(available);
}

/**
 * "Run now" with a toggle per piece (market feed, value chain, ...), so an administrator can test one piece at a time.
 * The choice is remembered in this browser; the market feed starts switched off. Pieces that have no code yet are shown but cannot be picked.
 */
export function RunNowMenu({ available, running, onStarted, size = "sm", variant = "outline", className }: {
  available: RunPieceId[];
  running: boolean;
  onStarted?: () => void;
  size?: "sm" | "default";
  variant?: "outline" | "default";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<RunPieceId[]>(() => defaultSelection(available));
  const [starting, setStarting] = useState(false);
  const baseId = useId();
  const availableKey = available.join(",");

  useEffect(() => {
    setSelected(savedSelection(availableKey.split(",").filter(Boolean) as RunPieceId[]));
  }, [availableKey]);

  function toggle(id: RunPieceId, on: boolean) {
    const next = RUN_PIECES.map((p) => p.id).filter((p) => (p === id ? on : selected.includes(p)));
    setSelected(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }

  async function start() {
    setStarting(true);
    const r = await fetch("/api/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pieces: selected }) });
    const j = await r.json().catch(() => ({}));
    setStarting(false);
    if (r.ok) {
      toast.success(j.message ?? "Run started");
      setOpen(false);
    } else toast.error(j.issues?.[0]?.message ?? j.error ?? "Could not start a run");
    window.dispatchEvent(new Event("mr:refresh-status"));
    onStarted?.();
  }

  const busy = starting || running;
  return (
    <P.Root open={open} onOpenChange={setOpen}>
      <P.Trigger asChild>
        <Button size={size} variant={variant} disabled={busy} className={className} aria-label={running ? "Run in progress" : "Run now: choose what to run"}>
          {busy ? <Loader2 className="animate-spin" /> : <Play />} {running ? "Run in progress" : "Run now"}
          {busy ? null : <ChevronDown className="opacity-60" />}
        </Button>
      </P.Trigger>
      <P.Portal>
        <P.Content align="end" sideOffset={6} aria-label="Choose what to run" className="z-50 w-80 rounded-md border border-border bg-surface p-3 text-sm shadow-lg">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">What to run</p>
          <ul className="space-y-3">
            {RUN_PIECES.map((p) => {
              const can = available.includes(p.id);
              const id = `${baseId}-${p.id}`;
              return (
                <li key={p.id} className="flex items-start gap-3">
                  <div className="pt-0.5">
                    <Switch id={id} checked={can && selected.includes(p.id)} onCheckedChange={(v) => toggle(p.id, v)} disabled={!can} label={can ? p.label : `${p.label} (not built yet)`} describedBy={`${id}-desc`} />
                  </div>
                  <label htmlFor={id} className={can ? "cursor-pointer" : "text-muted"}>
                    <span className="block font-medium">{p.label}{can ? "" : " · not built yet"}</span>
                    <span id={`${id}-desc`} className="block text-xs text-muted">{p.description}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          {selected.includes("feed") ? (
            <p role="note" className="mt-3 rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
              Market feed is on: this re-collects all sources, uses AI and search budget, and may send Telegram highlights.
            </p>
          ) : null}
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3">
            <span className="text-xs text-muted">{selected.length ? `${selected.length} selected` : "Pick at least one"}</span>
            <Button size="sm" onClick={start} disabled={busy || !selected.length}>
              {starting ? <Loader2 className="animate-spin" /> : <Play />} Start run
            </Button>
          </div>
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}
