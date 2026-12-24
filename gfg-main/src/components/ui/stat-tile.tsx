import * as React from "react";
import { cn } from "@/lib/utils";

/** Grid for stat tiles: 2 per row on phones, up to 4–6 on desktop. */
export function StatGrid({ children, className, wide = false }: { children: React.ReactNode; className?: string; wide?: boolean }) {
  return (
    <div className={cn("grid grid-cols-2 gap-3", wide ? "md:grid-cols-3 xl:grid-cols-6" : "md:grid-cols-4", className)}>
      {children}
    </div>
  );
}

export interface StatTileProps {
  label: string;
  value: React.ReactNode;
  /** Small line under the value: context, change, or "of 2,000". */
  hint?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: "default" | "good" | "warn" | "bad";
  onClick?: () => void;
  className?: string;
}

const TONES = {
  default: "text-foreground",
  good: "text-success",
  warn: "text-warning",
  bad: "text-destructive",
};

export function StatTile({ label, value, hint, icon: Icon, tone = "default", onClick, className }: StatTileProps) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn(
        "flex flex-col rounded-xl border border-border bg-card p-3 sm:p-4 text-left",
        onClick && "transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground truncate">{label}</p>
        {Icon && <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />}
      </div>
      <p className={cn("mt-1.5 text-xl sm:text-2xl font-semibold tabular-nums tracking-tight", TONES[tone])}>{value}</p>
      {hint && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{hint}</p>}
    </Tag>
  );
}
