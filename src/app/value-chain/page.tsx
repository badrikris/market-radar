import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { ChainMap } from "@/components/value-chain/chain-map";
import { SegmentCard } from "@/components/value-chain/segment-card";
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
  const chain = segments.filter((s) => s.kind === "value_chain");
  const adjacencies = segments.filter((s) => s.kind === "adjacency");

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl space-y-10 pb-24">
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
          <>
            <ChainMap segments={segments} />
            <section aria-labelledby="vc-heading" className="space-y-4">
              <h2 id="vc-heading" className="text-lg font-semibold">Value chain</h2>
              {chain.map((s) => <SegmentCard key={s.code} s={s} />)}
            </section>
            <section aria-labelledby="adj-heading" className="space-y-4">
              <div>
                <h2 id="adj-heading" className="text-lg font-semibold">Adjacencies</h2>
                <p className="text-sm text-muted">Sizes here are end markets or the nearest third-party market, often US only. They are not services spend, so they are not comparable with the value chain figures.</p>
              </div>
              {adjacencies.map((s) => <SegmentCard key={s.code} s={s} />)}
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
