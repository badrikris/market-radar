import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { ValueChainDiagram } from "@/components/value-chain/value-chain-diagram";
import { EmptyState } from "@/components/ui/states";
import { getCurrentUser } from "@/lib/auth/current";
import { getDb } from "@/lib/db/client";
import { getValueChain } from "@/lib/value-chain/queries";
import { PLAYER_SELECTION_RULE } from "@/lib/value-chain/data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "STM Value Chain" };

export default async function ValueChainPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const segments = await getValueChain(await getDb());

  return (
    <AppShell>
      <div className="mx-auto max-w-[1400px] space-y-6 pb-24">
        <header className="space-y-2">
          <h1 className="text-2xl font-semibold">STM value chain</h1>
          <p className="max-w-3xl text-sm text-muted">
            Each step of the scholarly publishing value chain and TNQ&apos;s adjacencies, with market size, key players and the source behind every figure.
            Segments and codes follow the TNQ Adjacency Matrix. TNQ working estimates are labelled as such; third-party figures link to the report they come from.
          </p>
          <p className="max-w-3xl text-xs text-muted">{PLAYER_SELECTION_RULE}</p>
        </header>

        {segments.length === 0 ? (
          <EmptyState title="Value chain data is not loaded">
            Run <code>npm run db:migrate</code> and <code>npm run db:seed</code> to load the segments, market sizes and sources.
          </EmptyState>
        ) : (
          <ValueChainDiagram segments={segments} />
        )}
      </div>
    </AppShell>
  );
}
