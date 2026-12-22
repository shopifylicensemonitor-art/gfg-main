import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Sticky action bar. Phones: pinned above the bottom tabs, full width, so the
 * main action is always in reach. Desktop: right-aligned under the form.
 * Leave space for it with <ActionBarSpacer /> at the end of the page on phones.
 */
export function ActionBar({ children, className, hint }: { children: React.ReactNode; className?: string; hint?: React.ReactNode }) {
  return (
    <div
      className={cn(
        // Phone: fixed above the bottom tab bar and the home bar
        "fixed inset-x-0 bottom-[calc(var(--bottom-tabs-height)+var(--safe-area-bottom))] z-40 border-t border-border bg-background/95 px-4 py-3 backdrop-blur",
        // Desktop (where the bottom tabs are gone): in the page flow
        "lg:static lg:z-auto lg:border-0 lg:bg-transparent lg:px-0 lg:py-0 lg:backdrop-blur-none",
        className,
      )}
    >
      <div className="flex items-center gap-2 lg:justify-end">
        {hint && <div className="mr-auto hidden text-sm text-muted-foreground lg:block">{hint}</div>}
        <div className="flex flex-1 gap-2 lg:flex-none [&>*]:flex-1 lg:[&>*]:flex-none">{children}</div>
      </div>
    </div>
  );
}

/** Keeps page content clear of the fixed action bar on phones. */
export function ActionBarSpacer() {
  return <div aria-hidden="true" className="h-20 lg:hidden" />;
}
