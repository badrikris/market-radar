import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current";
import { allowedDomains } from "@/lib/auth/users";
import { safeNext } from "@/lib/admin/redirect";
import { Logo } from "@/components/shell/logo";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; mode?: string }> }) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  const user = await getCurrentUser().catch(() => null);
  if (user) redirect(next);
  const domains = allowedDomains();
  const registrationOpen = process.env.REGISTRATION_OPEN !== "false";

  return (
    <main className="flex min-h-screen flex-col bg-surface-2">
      <div className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-[400px]">
          <div className="mb-8 flex flex-col items-center text-center">
            <Logo className="[&_svg]:size-9 [&>span:last-child]:text-xl" />
            <p className="mt-3 text-sm text-muted">Market intelligence and opportunity discovery for TNQ Tech product teams.</p>
          </div>
          <div className="rounded-lg border border-border bg-surface p-6 shadow-sm">
            <LoginForm next={next} domains={domains} registrationOpen={registrationOpen} initialMode={sp.mode === "register" && registrationOpen ? "register" : "login"} />
          </div>
          <p className="mt-6 text-center text-xs text-muted">
            Access is limited to authorised {domains.length ? "organisation " : ""}accounts. Your reading history is private to you.
          </p>
        </div>
      </div>
    </main>
  );
}
