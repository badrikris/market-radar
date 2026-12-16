import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { getCurrentUser } from "@/lib/auth/current";
import { getDb } from "@/lib/db/client";
import { loadResources, resourcesPageFrom } from "@/lib/resources/queries";
import { ResourcesView } from "@/components/resources/resources-view";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Resources" };

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function ResourcesPage({ searchParams }: { searchParams: SP }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => ((Array.isArray(v) ? v[0] : v) ?? "").slice(0, 200);
  const filter = { type: one(sp.type) || null, segment: one(sp.segment) || null, q: one(sp.q) || null };
  const raw = await loadResources(await getDb());
  const data = resourcesPageFrom(raw, filter);
  const all = resourcesPageFrom(raw);
  return (
    <AppShell>
      <ResourcesView data={data} segmentOptions={all.groups.map((g) => g.segment)} filter={filter} />
    </AppShell>
  );
}
