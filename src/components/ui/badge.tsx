import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium leading-none", {
  variants: {
    variant: {
      default: "bg-surface-2 text-muted border border-border",
      brand: "bg-brand-50 text-brand-700 dark:bg-brand/15 dark:text-brand",
      success: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400",
      warning: "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-400",
      danger: "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-400",
      outline: "border border-border text-fg",
    },
  },
  defaultVariants: { variant: "default" },
});

export function Badge({ className, variant, ...props }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
