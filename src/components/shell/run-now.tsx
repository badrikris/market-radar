"use client";
import { useEffect, useId, useState } from "react";
import * as P from "@radix-ui/react-popover";
import { ChevronDown, Loader2, Play } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/fields";
import { RUN_PIECES, type RunPieceId } from "@/lib/pipeline/pieces";

const STORAGE_KEY = "mr-run-pieces";

function savedSelection(available: RunPieceId[]): RunPieceId[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (Array.isArray(raw)) return available.filter((id) => raw.includes(id));
  } catch {
    // Ignore a corrupt value and fall back to every piece.
  }
  return available;
}

/**
 * "Run now" with a toggle per piece (market feed, value chain, ...), so an administrator can test one piece at a time.
 * The choice is remembered in this browser. Pieces that have no code yet are shown but cannot be picked.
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
  const [selected, setSelected] = useState<RunPieceId[]>(available);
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
    } else toast.error(j.error ?? "Could not start a run");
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
        <P.Content align="end" sideOffset={6} className="z-50 w-80 rounded-md border border-border bg-surface p-3 text-sm shadow-lg">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">What to run</p>
          <ul className="space-y-3">
            {RUN_PIECES.map((p) => {
              const can = available.includes(p.id);
              const id = `${baseId}-${p.id}`;
              return (
                <li key={p.id} className="flex items-start gap-3">
                  <div className="pt-0.5">
                    {can ? <Switch id={id} checked={selected.includes(p.id)} onCheckedChange={(v) => toggle(p.id, v)} label={p.label} /> : <Switch id={id} checked={false} onCheckedChange={() => undefined} disabled label={`${p.label} (not built yet)`} />}
                  </div>
                  <label htmlFor={id} className={can ? "cursor-pointer" : "text-muted"}>
                    <span className="block font-medium">{p.label}{can ? "" : " · not built yet"}</span>
                    <span className="block text-xs text-muted">{p.description}</span>
                  </label>
                </li>
              );
            })}
          </ul>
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
