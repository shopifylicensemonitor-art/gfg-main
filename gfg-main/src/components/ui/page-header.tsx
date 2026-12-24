import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Page header. Phone: title with one action beside it, the description under
 * both. Desktop: title and description on the left, actions on the right.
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
    <header className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 sm:gap-x-6", className)}>
      <div className="min-w-0 self-center sm:self-start">
        {eyebrow && <p className="text-xs font-medium text-muted-foreground mb-1">{eyebrow}</p>}
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground truncate">{title}</h1>
      </div>
      {(actions || primaryAction) && (
        <div className="flex items-center gap-2 sm:row-span-2">
          {actions && <div className="hidden sm:flex items-center gap-2">{actions}</div>}
          {primaryAction}
        </div>
      )}
      {description && <p className="col-span-2 mt-1 text-pretty text-sm text-muted-foreground sm:col-span-1 sm:col-start-1">{description}</p>}
    </header>
  );
}
