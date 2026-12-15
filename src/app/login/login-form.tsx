"use client";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/fields";
import { cn } from "@/lib/utils";

type Mode = "login" | "register";

export function LoginForm({ next, domains, registrationOpen, initialMode }: { next: string; domains: string[]; registrationOpen: boolean; initialMode: Mode }) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const domainOk = !domains.length || !email.includes("@") || domains.includes(email.trim().toLowerCase().split("@")[1] ?? "");
  const tooShort = mode === "register" && password.length > 0 && password.length < 12;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (mode === "register" && password.length < 12) return setError("Use at least 12 characters for your password.");
    if (mode === "register" && !domainOk) return setError(`Use your organisation email address (${domains.map((d) => `@${d}`).join(", ")}).`);
    setBusy(true);
    try {
      const r = await fetch(mode === "login" ? "/api/auth/login" : "/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(mode === "login" ? { email, password } : { email, name, password }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        setError(j.issues?.[0]?.message ?? j.error ?? "Something went wrong. Try again.");
        setBusy(false);
        return;
      }
      window.location.assign(next);
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
      setBusy(false);
    }
  }

  const switchTo = (m: Mode) => {
    setMode(m);
    setError(null);
  };

  return (
    <div>
      {registrationOpen ? (
        <div className="mb-5 grid grid-cols-2 rounded-md bg-surface-2 p-0.5 text-sm" role="tablist" aria-label="Account">
          {(["login", "register"] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => switchTo(m)}
              className={cn("rounded px-3 py-1.5 transition-colors", mode === m ? "bg-surface font-medium text-fg shadow-sm" : "text-muted hover:text-fg")}>
              {m === "login" ? "Sign in" : "Create account"}
            </button>
          ))}
        </div>
      ) : (
        <h1 className="mb-5 text-base font-semibold">Sign in</h1>
      )}

      <form onSubmit={submit} className="space-y-4" noValidate>
        {mode === "register" ? (
          <div className="space-y-1.5">
            <Label htmlFor="name">Name</Label>
            <Input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
          </div>
        ) : null}
        <div className="space-y-1.5">
          <Label htmlFor="email">Work email</Label>
          <Input id="email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus
            aria-invalid={mode === "register" && !domainOk} aria-describedby={domains.length ? "domain-hint" : undefined} />
          {domains.length ? (
            <p id="domain-hint" className={cn("text-xs", mode === "register" && !domainOk ? "text-red-600 dark:text-red-400" : "text-muted")}>
              {mode === "register" ? "Registration is limited to " : "Organisation accounts: "}
              {domains.map((d) => `@${d}`).join(", ")}
            </p>
          ) : null}
        </div>
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <Label htmlFor="password">Password</Label>
            {mode === "login" ? <a href="/login/forgot" className="text-xs text-brand-700 hover:underline dark:text-brand">Forgot password?</a> : null}
          </div>
          <Input id="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} value={password}
            onChange={(e) => setPassword(e.target.value)} required minLength={mode === "register" ? 12 : 1} aria-describedby={mode === "register" ? "pw-hint" : undefined} />
          {mode === "register" ? (
            <p id="pw-hint" className={cn("text-xs", tooShort ? "text-red-600 dark:text-red-400" : "text-muted")}>At least 12 characters. A short phrase is easier to remember.</p>
          ) : null}
        </div>
        {error ? <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">{error}</p> : null}
        <Button type="submit" className="w-full" size="lg" disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : null}
          {mode === "login" ? "Sign in" : "Create account"}
        </Button>
      </form>
      {!registrationOpen ? <p className="mt-4 text-center text-xs text-muted">Need an account? Ask a Market Radar administrator.</p> : null}
    </div>
  );
}
