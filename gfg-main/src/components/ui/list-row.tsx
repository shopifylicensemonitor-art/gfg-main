import * as React from "react";
import { MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface RowAction {
  label: string;
  onSelect: () => void;
  icon?: React.ComponentType<{ className?: string }>;
  destructive?: boolean;
}

/** The "⋯" button and its menu. */
export function MoreMenu({ actions, label = "More actions", className }: { actions: RowAction[]; label?: string; className?: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onClick={(e) => e.stopPropagation()}
          className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}
        >
          <MoreHorizontal className="h-5 w-5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
        {actions.map((a) => (
          <DropdownMenuItem
            key={a.label}
            onSelect={a.onSelect}
            className={cn("gap-2", a.destructive && "text-destructive focus:text-destructive")}
          >
            {a.icon && <a.icon className="h-4 w-4" />}
            {a.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export interface ListRowProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  /** Under the text, e.g. a progress bar. */
  below?: React.ReactNode;
  /** Something on the left: an icon, avatar or status dot. */
  leading?: React.ReactNode;
  /** Shown on the right on every screen (e.g. a status pill). */
  trailing?: React.ReactNode;
  /** Extra columns, shown from tablet width up. */
  meta?: React.ReactNode[];
  /** The "⋯" menu. */
  actions?: RowAction[];
  onClick?: () => void;
  className?: string;
}

/**
 * List row: main text, small second line, a status on the right, a "⋯" menu.
 * From tablet up, extra columns (meta) appear between the text and the status.
 */
export function ListRow({ title, subtitle, below, leading, trailing, meta, actions, onClick, className }: ListRowProps) {
  const clickable = Boolean(onClick);
  return (
    <div
      className={cn(
        "density-row group flex min-h-[56px] items-center gap-3 px-3 py-2.5 sm:px-4",
        clickable && "cursor-pointer hover:bg-muted/40 focus-within:bg-muted/40",
        className,
      )}
      onClick={onClick}
    >
      {leading && <div className="shrink-0">{leading}</div>}
      <div className="min-w-0 flex-1">
        {clickable ? (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onClick?.(); }}
            className="block min-h-0 max-w-full truncate text-left text-sm font-medium text-foreground focus-visible:outline-none focus-visible:underline"
          >
            {title}
          </button>
        ) : (
          <p className="truncate text-sm font-medium text-foreground">{title}</p>
        )}
        {subtitle && <p className="truncate text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
        {below}
      </div>
      {meta && meta.length > 0 && (
        <div className="hidden md:flex items-center gap-6 text-sm text-muted-foreground tabular-nums">
          {meta.map((m, i) => <div key={i} className="min-w-[72px] text-right">{m}</div>)}
        </div>
      )}
      {trailing && <div className="shrink-0">{trailing}</div>}
      {actions && actions.length > 0 && <MoreMenu actions={actions} className="-mr-1" />}
    </div>
  );
}

/** A bordered card holding rows with dividers between them. */
export function ListGroup({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("divide-y divide-border overflow-hidden rounded-xl border border-border bg-card", className)}>{children}</div>;
}
