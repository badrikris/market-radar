import { Logo } from "@/components/shell/logo";

/** Centred card shared by the sign-in, forgot-password and reset-password pages. */
export function AuthCard({ children, footer }: { children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col bg-surface-2">
      <div className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-[400px]">
          <div className="mb-8 flex flex-col items-center text-center">
            <Logo className="[&_svg]:size-9 [&>span:last-child]:text-xl" />
            <p className="mt-3 text-sm text-muted">Market intelligence and opportunity discovery for TNQ Tech product teams.</p>
          </div>
          <div className="rounded-lg border border-border bg-surface p-6 shadow-sm">{children}</div>
          {footer ? <p className="mt-6 text-center text-xs text-muted">{footer}</p> : null}
        </div>
      </div>
    </main>
  );
}
