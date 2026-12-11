"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Play } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/** Starts an intelligence run on demand (administrators). Runs are button-triggered by default. */
export function RunNowButton({ running, size = "default" }: { running: boolean; size?: "default" | "sm" }) {
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  async function start() {
    setStarting(true);
    const r = await fetch("/api/runs", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const j = await r.json().catch(() => ({}));
    setStarting(false);
    if (r.ok) toast.success(`${j.message ?? "Intelligence run started."} The briefing appears here when it finishes.`);
    else toast.error(j.error ?? "Could not start a run");
    window.dispatchEvent(new Event("mr:refresh-status"));
    router.refresh();
  }
  const busy = starting || running;
  return (
    <Button size={size} onClick={start} disabled={busy}>
      {busy ? <Loader2 className="animate-spin" /> : <Play />} {running ? "Run in progress" : "Run now"}
    </Button>
  );
}
