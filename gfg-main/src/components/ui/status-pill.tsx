import { cn } from "@/lib/utils";

/**
 * Status pill: one word and a dot. Text shades are picked for at least 4.5:1
 * contrast on their tint in both themes.
 * Colours carry meaning and nothing else:
 * green = done/good, amber = check this, red = failed/bad, indigo = in progress,
 * grey = neutral.
 */
export type StatusKind =
  | "draft" | "sending" | "paused" | "completed" | "failed"
  | "replied" | "unsubscribed" | "valid" | "risky" | "invalid"
  | "active" | "pending" | "sent" | "unchecked";

type Tone = "neutral" | "progress" | "good" | "warn" | "bad";

const STATUS: Record<StatusKind, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "neutral" },
  sending: { label: "Sending", tone: "progress" },
  pending: { label: "Waiting", tone: "progress" },
  paused: { label: "Paused", tone: "warn" },
  completed: { label: "Completed", tone: "good" },
  sent: { label: "Sent", tone: "good" },
  failed: { label: "Failed", tone: "bad" },
  replied: { label: "Replied", tone: "good" },
  unsubscribed: { label: "Unsubscribed", tone: "neutral" },
  valid: { label: "Valid", tone: "good" },
  risky: { label: "Risky", tone: "warn" },
  invalid: { label: "Invalid", tone: "bad" },
  active: { label: "Active", tone: "good" },
  unchecked: { label: "Not checked", tone: "neutral" },
};

const TONE: Record<Tone, { pill: string; dot: string }> = {
  neutral: { pill: "bg-muted text-muted-foreground", dot: "bg-muted-foreground/60" },
  progress: { pill: "bg-primary/10 text-[hsl(239_70%_45%)] dark:text-[hsl(239_90%_78%)]", dot: "bg-primary" },
  good: { pill: "bg-success/15 text-[hsl(152_75%_22%)] dark:text-success", dot: "bg-success" },
  warn: { pill: "bg-warning/15 text-[hsl(28_90%_28%)] dark:text-warning", dot: "bg-warning" },
  bad: { pill: "bg-destructive/15 text-[hsl(350_75%_36%)] dark:text-[hsl(350_95%_72%)]", dot: "bg-destructive" },
};

// eslint-disable-next-line react-refresh/only-export-components
export function statusOf(value: string | null | undefined): StatusKind {
  const v = String(value || "").toLowerCase();
  return (v in STATUS ? v : "draft") as StatusKind;
}

export interface StatusPillProps {
  status: StatusKind | string | null | undefined;
  /** Override the word shown (the colour still follows the status). */
  label?: string;
  className?: string;
}

export function StatusPill({ status, label, className }: StatusPillProps) {
  const kind = statusOf(status);
  const { tone } = STATUS[kind];
  const t = TONE[tone];
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap", t.pill, className)}>
      <span aria-hidden="true" className={cn("h-1.5 w-1.5 rounded-full", t.dot, kind === "sending" && "animate-pulse")} />
      {label ?? STATUS[kind].label}
    </span>
  );
}
