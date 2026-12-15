"use client";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/fields";

export function ForgotForm() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await fetch("/api/auth/forgot", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setError(j.issues?.[0]?.message ?? j.error ?? "Something went wrong. Try again.");
      else setSent(true);
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    }
    setBusy(false);
  }

  if (sent) {
    return (
      <div role="status" className="space-y-3 text-sm">
        <p>If an account exists for <strong>{email.trim()}</strong>, we have sent it a link to set a new password. The link works once, for 60 minutes.</p>
        <p className="text-muted">No email after a few minutes? Check your spam folder, or ask an administrator.</p>
        <a href="/login" className="text-brand-700 hover:underline dark:text-brand">Back to sign in</a>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <p className="text-sm text-muted">Enter your work email. We will send you a link to set a new password.</p>
      <div className="space-y-1.5">
        <Label htmlFor="email">Work email</Label>
        <Input id="email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
      </div>
      {error ? <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">{error}</p> : null}
      <Button type="submit" className="w-full" size="lg" disabled={busy || !email.includes("@")}>
        {busy ? <Loader2 className="animate-spin" /> : null}
        Send reset link
      </Button>
      <p className="text-center text-xs"><a href="/login" className="text-brand-700 hover:underline dark:text-brand">Back to sign in</a></p>
    </form>
  );
}
