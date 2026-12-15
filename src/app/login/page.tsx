import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current";
import { safeNext } from "@/lib/admin/redirect";
import { allowedDomains, loginDisabled } from "@/lib/auth/users";
import { AuthCard } from "./auth-card";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; mode?: string }> }) {
  if (loginDisabled()) redirect("/");
  const sp = await searchParams;
  const next = safeNext(sp.next);
  const user = await getCurrentUser().catch(() => null);
  if (user) redirect(next);
  const domains = allowedDomains();
  const registrationOpen = process.env.REGISTRATION_OPEN !== "false";

  return (
    <AuthCard footer={<>Access is limited to authorised {domains.length ? "organisation " : ""}accounts. Your reading history is private to you.</>}>
      <LoginForm next={next} domains={domains} registrationOpen={registrationOpen} initialMode={sp.mode === "register" && registrationOpen ? "register" : "login"} />
    </AuthCard>
  );
}
