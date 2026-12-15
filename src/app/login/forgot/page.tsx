import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { emailMissingSettings } from "@/lib/email/send";
import { loginDisabled } from "@/lib/auth/users";
import { AuthCard } from "../auth-card";
import { ForgotForm } from "./forgot-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Forgot password" };

export default function ForgotPasswordPage() {
  if (loginDisabled()) redirect("/");
  const missing = emailMissingSettings();
  return (
    <AuthCard>
      <h1 className="mb-2 text-base font-semibold">Forgot password</h1>
      {missing.length ? (
        <div role="status" className="space-y-3 text-sm">
          <p className="text-muted">Password reset by email is not set up yet. An administrator needs to set {missing.join(", ")} on the server.</p>
          <a href="/login" className="text-brand-700 hover:underline dark:text-brand">Back to sign in</a>
        </div>
      ) : (
        <ForgotForm />
      )}
    </AuthCard>
  );
}
