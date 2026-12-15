import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { loginDisabled } from "@/lib/auth/users";
import { AuthCard } from "../auth-card";
import { ResetForm } from "./reset-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Set a new password" };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  if (loginDisabled()) redirect("/");
  const { token } = await searchParams;
  return (
    <AuthCard>
      <h1 className="mb-2 text-base font-semibold">Set a new password</h1>
      {token ? (
        <ResetForm token={token} />
      ) : (
        <p className="text-sm text-muted">This link is incomplete. <a href="/login/forgot" className="text-brand-700 hover:underline dark:text-brand">Ask for a new reset link</a>.</p>
      )}
    </AuthCard>
  );
}
