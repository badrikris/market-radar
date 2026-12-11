"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { OpportunitySheet } from "./opportunity-sheet";

/**
 * Handles links from the Market Feed: `?insight=<id>` scrolls to (and highlights) the insight,
 * switching to its briefing when it belongs to another one; `?opportunity=<id>` opens the opportunity sheet.
 */
export function IntelligenceDeepLink({ insightId, opportunityId, currentBriefingId, isAdmin }: { insightId: string | null; opportunityId: string | null; currentBriefingId: string | null; isAdmin: boolean }) {
  const router = useRouter();
  const [oppOpen, setOppOpen] = useState(!!opportunityId);

  useEffect(() => {
    if (!insightId) return;
    const el = document.getElementById(`insight-${insightId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      el.classList.add("ring-2", "ring-brand");
      const t = setTimeout(() => el.classList.remove("ring-2", "ring-brand"), 2500);
      return () => clearTimeout(t);
    }
    let cancelled = false;
    fetch(`/api/insights/${encodeURIComponent(insightId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { insight?: { briefing_id?: string | null } } | null) => {
        if (cancelled) return;
        const bid = d?.insight?.briefing_id;
        if (bid && bid !== currentBriefingId) router.replace(`/intelligence?briefing=${encodeURIComponent(bid)}&insight=${encodeURIComponent(insightId)}`);
        else toast.error("That insight is no longer available.");
      })
      .catch(() => !cancelled && toast.error("Could not load that insight."));
    return () => {
      cancelled = true;
    };
  }, [insightId, currentBriefingId, router]);

  if (!opportunityId) return null;
  return <OpportunitySheet id={opportunityId} open={oppOpen} onOpenChange={setOppOpen} isAdmin={isAdmin} onChanged={() => router.refresh()} />;
}
