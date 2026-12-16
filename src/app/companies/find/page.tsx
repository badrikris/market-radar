import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current";
import { getDb } from "@/lib/db/client";
import { findCompanySlug } from "@/lib/intel/companies";

export const dynamic = "force-dynamic";

/** Opens a company profile from a name (feed sidebar, cards). Unknown names fall back to a directory search. */
export default async function FindCompany({ searchParams }: { searchParams: Promise<{ name?: string | string[] }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const raw = (await searchParams).name;
  const name = (Array.isArray(raw) ? raw[0] : raw)?.slice(0, 200) ?? "";
  const slug = name ? await findCompanySlug(await getDb(), name) : null;
  redirect(slug ? `/companies/${slug}` : `/companies?q=${encodeURIComponent(name)}`);
}
