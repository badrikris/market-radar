import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { getCurrentUser } from "@/lib/auth/current";
import { getDb } from "@/lib/db/client";
import { getIntelligencePage } from "@/lib/intel/queries";
import { BriefingHeader } from "@/components/intelligence/briefing-header";
import { ConfigRequired, ExecutiveSummary, Investigations, NoBriefing, ThreatRadar } from "@/components/intelligence/sections";
import { InsightsSection } from "@/components/intelligence/insights-section";
import { ThemesSection } from "@/components/intelligence/themes-section";
import { OpportunityRadar } from "@/components/intelligence/opportunity-radar";
import { CompanyWatchlist } from "@/components/intelligence/company-watchlist";
import { PmQuestions } from "@/components/intelligence/pm-questions";
import { IntelligenceDeepLink } from "@/components/intelligence/deep-link";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOrNull = (v?: string) => (v && UUID.test(v) ? v : null);

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Market Intelligence" };

type SP = Promise<{ briefing?: string; date?: string; kind?: string; insight?: string; opportunity?: string }>;

export default async function IntelligencePage({ searchParams }: { searchParams: SP }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const sp = await searchParams;
  const data = await getIntelligencePage(await getDb(), user.id, { briefingId: sp.briefing ?? null, date: sp.date ?? null, kind: sp.kind ?? null });
  const b = data.briefing;
  const aiMissing = b?.status === "ai_not_configured" || !data.ai.configured;

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl space-y-12 pb-24">
        <IntelligenceDeepLink insightId={uuidOrNull(sp.insight)} opportunityId={uuidOrNull(sp.opportunity)} currentBriefingId={b?.id ?? null} isAdmin={user.role === "admin"} />
        {!b ? (
          <>
            <NoBriefing running={data.running} nextRunAt={data.nextRunAt} timezone={data.timezone} isAdmin={user.role === "admin"} />
            {!data.ai.configured ? <ConfigRequired missing={data.ai.missing} provider={data.ai.provider} /> : null}
            {data.themes.length ? <ThemesSection themes={data.themes} /> : null}
            <CompanyWatchlist companies={data.watchlist} />
          </>
        ) : (
          <>
            <BriefingHeader briefing={b} briefings={data.briefings} lastSuccessAt={data.lastSuccessAt} timezone={data.timezone} />
            {aiMissing ? <ConfigRequired missing={data.ai.missing} provider={data.ai.provider} /> : null}
            {b.status !== "ai_not_configured" ? <ExecutiveSummary points={b.executive_summary} signals={data.signals} /> : null}
            {b.status !== "ai_not_configured" || data.insights.length ? <InsightsSection insights={data.insights} signals={data.signals} /> : null}
            <ThemesSection themes={data.themes} />
            <OpportunityRadar opportunities={data.opportunities} isAdmin={user.role === "admin"} />
            {b.status !== "ai_not_configured" || data.threats.length ? <ThreatRadar threats={data.threats} signals={data.signals} /> : null}
            <CompanyWatchlist companies={data.watchlist} />
            {b.status !== "ai_not_configured" ? <Investigations items={b.investigations} signals={data.signals} /> : null}
            {b.pm_questions.length ? <PmQuestions questions={b.pm_questions} answers={data.pmAnswers} /> : null}
          </>
        )}
      </div>
    </AppShell>
  );
}
