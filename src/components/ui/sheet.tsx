"use client";
import * as React from "react";
import * as D from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export const Sheet = D.Root;
export const SheetTrigger = D.Trigger;
export const SheetClose = D.Close;

/** Side drawer used for details (company, opportunity, settings, admin). */
export function SheetContent({ side = "right", className, children, title, description, wide }: { side?: "right" | "left" | "bottom"; className?: string; children: React.ReactNode; title: string; description?: string; wide?: boolean }) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-40 bg-slate-900/20 backdrop-blur-[2px] dark:bg-black/40" />
      <D.Content
        className={cn(
          "fixed z-50 flex flex-col glass-pop outline-none",
          side === "right" && cn("inset-y-0 right-0 w-full border-l border-glass-border", wide ? "sm:max-w-3xl" : "sm:max-w-xl"),
          side === "left" && "inset-y-0 left-0 w-full max-w-sm border-r border-glass-border",
          side === "bottom" && "inset-x-0 bottom-0 max-h-[85vh] rounded-t-2xl border-t border-glass-border",
          className,
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div>
            <D.Title className="text-base font-semibold">{title}</D.Title>
            {description ? <D.Description className="mt-0.5 text-sm text-muted">{description}</D.Description> : <D.Description className="sr-only">{title}</D.Description>}
          </div>
          <D.Close className="rounded p-1 text-muted hover:bg-surface-2" aria-label="Close">
            <X className="size-4" />
          </D.Close>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </D.Content>
    </D.Portal>
  );
}
