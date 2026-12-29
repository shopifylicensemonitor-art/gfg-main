import { cn } from "@/lib/utils";

/** A thin bar: how much of something is done, in percent. */
export function Progress({ value, label, muted, className }: { value: number; label: string; muted?: boolean; className?: string }) {
  return (
    <div className={cn("h-1.5 overflow-hidden rounded-full bg-muted", className)} role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn("bar-fill h-full rounded-full", muted ? "bg-muted-foreground/50" : "bg-primary")} style={{ width: `${value}%` }} />
    </div>
  );
}
