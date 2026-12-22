import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Page header. Phone: title with one action beside it, description folded to
 * one line. Desktop: title and description on the left, actions on the right.
 */
export interface PageHeaderProps {
  title: string;
  description?: string;
  /** Small line above the title, e.g. the menu group. */
  eyebrow?: string;
  /** The main action, always visible (also on phones). */
  primaryAction?: React.ReactNode;
  /** Extra actions, shown from tablet width up. */
  actions?: React.ReactNode;
  className?: string;
}

export function PageHeader({ title, description, eyebrow, primaryAction, actions, className }: PageHeaderProps) {
  return (
    <header className={cn("flex items-start justify-between gap-3 sm:gap-6", className)}>
      <div className="min-w-0 flex-1">
        {eyebrow && <p className="text-xs font-medium text-muted-foreground mb-1">{eyebrow}</p>}
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground truncate">{title}</h1>
        {description && (
          <p className="mt-1 text-sm text-muted-foreground line-clamp-1 sm:line-clamp-none">{description}</p>
        )}
      </div>
      {(actions || primaryAction) && (
        <div className="flex shrink-0 items-center gap-2">
          {actions && <div className="hidden sm:flex items-center gap-2">{actions}</div>}
          {primaryAction}
        </div>
      )}
    </header>
  );
}
