import * as React from "react";
import { cn } from "@/lib/utils";

/** Consistent empty / error / configuration-required states. */
export function EmptyState({ icon, title, children, action, tone = "neutral", className }: { icon?: React.ReactNode; title: string; children?: React.ReactNode; action?: React.ReactNode; tone?: "neutral" | "warning" | "error"; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center rounded-lg border border-dashed px-6 py-10 text-center", tone === "neutral" && "border-border", tone === "warning" && "border-amber-300 bg-amber-50/50 dark:bg-amber-500/5", tone === "error" && "border-red-300 bg-red-50/50 dark:bg-red-500/5", className)}>
      {icon ? <div className="mb-3 text-muted [&_svg]:size-6">{icon}</div> : null}
      <p className="font-medium">{title}</p>
      {children ? <div className="mt-1 max-w-md text-sm text-muted">{children}</div> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded bg-border/60", className)} />;
}
