import { cn } from "@/lib/utils";

export interface Chip {
  value: string;
  label: string;
  count?: number;
}

export interface FilterChipsProps {
  chips: Chip[];
  /** Selected value(s). Single-select when a string, multi-select when an array. */
  value: string | string[];
  onChange: (value: string | string[]) => void;
  label: string;
  className?: string;
}

/**
 * Filter chips. Phones: one line that scrolls sideways. Desktop: they wrap.
 * Each chip is a toggle button with aria-pressed.
 */
export function FilterChips({ chips, value, onChange, label, className }: FilterChipsProps) {
  const multi = Array.isArray(value);
  const isOn = (v: string) => (multi ? (value as string[]).includes(v) : value === v);
  const toggle = (v: string) => {
    if (!multi) return onChange(v);
    const list = value as string[];
    onChange(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  };

  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        "sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0",
        className,
      )}
    >
      {chips.map((c) => {
        const on = isOn(c.value);
        return (
          <button
            key={c.value}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(c.value)}
            className={cn(
              "inline-flex h-11 shrink-0 md:h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              on
                ? "border-transparent bg-foreground text-background"
                : "border-transparent bg-card text-muted-foreground hover:text-foreground hover:bg-muted/50",
            )}
          >
            {c.label}
            {c.count != null && (
              <span className={cn("tabular-nums text-xs", on ? "text-background/80" : "text-muted-foreground")}>{c.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
