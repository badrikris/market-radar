import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current";
import { loginDisabled } from "@/lib/auth/users";
import { getDb } from "@/lib/db/client";
import { getAppStatus } from "@/lib/status/status";
import { availablePieces } from "@/lib/pipeline/piece-runners";
import { Header } from "./header";

/** Server wrapper for both primary pages: authenticates and renders the global header. */
export async function AppShell({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const status = await getAppStatus(await getDb(), user.id);
  return (
    <>
      <Header user={{ name: user.name, email: user.email, role: user.role, loginDisabled: loginDisabled() }} initialStatus={status} runPieces={availablePieces()} />
      <main className="mx-auto max-w-[1400px] px-4 py-5">{children}</main>
    </>
  );
}
