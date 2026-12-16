import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { CompanyDirectory } from "@/components/companies/company-directory";
import { getCurrentUser } from "@/lib/auth/current";
import { getDb } from "@/lib/db/client";
import { listCompanies } from "@/lib/intel/companies";
import { THEMES } from "@/lib/config/taxonomy";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Company Profiles" };

export default async function CompaniesPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const rawQ = (await searchParams).q;
  const initialQ = (Array.isArray(rawQ) ? rawQ[0] : rawQ)?.slice(0, 200) ?? "";
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const db = await getDb();
  const [companies, themes] = await Promise.all([listCompanies(db, user.id), db.query<{ slug: string; name: string }>("select slug, name from themes")]);
  const themeLabels: Record<string, string> = Object.fromEntries(Object.entries(THEMES).map(([k, v]) => [k, v.name]));
  for (const t of themes.rows) themeLabels[t.slug] = t.name;

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl space-y-6 pb-24">
        <div className="border-b border-border pb-3">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted">Organisations</p>
          <h1 className="text-xl font-semibold tracking-tight">Company profiles</h1>
          <p className="mt-1 text-sm text-muted">Every organisation in Market Radar. Counts and developments come from articles the market feed has collected that name the company or one of its aliases.</p>
        </div>
        <CompanyDirectory companies={companies} labels={{ themes: themeLabels }} initialQ={initialQ} />
      </div>
    </AppShell>
  );
}
