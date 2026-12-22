import * as React from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ActionBar, ActionBarSpacer } from "@/components/ui/action-bar";

export interface StepDef {
  id: string;
  title: string;
  /** Short line under the title in the desktop step list. */
  hint?: string;
}

export interface StepperProps {
  steps: StepDef[];
  current: number;
  onStepChange: (index: number) => void;
  /** The current step's form. */
  children: React.ReactNode;
  /** Return an error message to stop Next, or null to go on. */
  validate?: (index: number) => string | null;
  /** Label of the last step's button, e.g. "Launch". */
  finishLabel?: string;
  onFinish?: () => void;
  busy?: boolean;
  className?: string;
}

/**
 * Stepper. Phones: one step per screen, a "Step 2 of 5" line and progress bar,
 * Back / Next pinned at the bottom. Desktop: the steps listed on the left
 * (earlier ones can be reopened), the form on the right.
 */
export function Stepper({
  steps, current, onStepChange, children, validate, finishLabel = "Finish", onFinish, busy = false, className,
}: StepperProps) {
  const [error, setError] = React.useState<string | null>(null);
  const last = current === steps.length - 1;
  const headingRef = React.useRef<HTMLHeadingElement>(null);

  // When the step changes (not on first load), move focus to its heading so
  // screen readers announce it.
  const firstRender = React.useRef(true);
  React.useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    headingRef.current?.focus();
    setError(null);
  }, [current]);

  const next = () => {
    const problem = validate ? validate(current) : null;
    if (problem) { setError(problem); return; }
    if (last) onFinish?.();
    else onStepChange(current + 1);
  };

  const pct = Math.round(((current + 1) / steps.length) * 100);

  return (
    <div className={cn("md:grid md:grid-cols-[220px_1fr] md:gap-8", className)}>
      {/* Desktop: the steps on the left */}
      <nav aria-label="Steps" className="hidden md:block">
        <ol className="space-y-1">
          {steps.map((s, i) => {
            const done = i < current;
            const here = i === current;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  disabled={i > current}
                  onClick={() => onStepChange(i)}
                  aria-current={here ? "step" : undefined}
                  className={cn(
                    "flex w-full items-start gap-3 rounded-control px-3 py-2 text-left transition-colors",
                    here ? "bg-primary/10" : "hover:bg-muted/50 disabled:hover:bg-transparent",
                    "disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  )}
                >
                  <span className={cn(
                    "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                    done ? "bg-primary text-primary-foreground" : here ? "border-2 border-primary text-primary dark:text-accent" : "border border-border text-muted-foreground",
                  )}>
                    {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                  </span>
                  <span className="min-w-0">
                    <span className={cn("block text-sm font-medium", here || done ? "text-foreground" : "text-muted-foreground")}>{s.title}</span>
                    {s.hint && <span className="block text-xs text-muted-foreground">{s.hint}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="min-w-0">
        {/* Phones: where you are */}
        <div className="md:hidden mb-4">
          <p className="text-xs font-medium text-muted-foreground">Step {current + 1} of {steps.length}</p>
          <div className="mt-1.5 h-1 rounded-full bg-muted overflow-hidden" aria-hidden="true">
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
          </div>
        </div>

        <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold text-foreground outline-none">
          {steps[current]?.title}
        </h2>
        <div className="mt-4">{children}</div>

        {error && <p role="alert" className="mt-4 text-sm text-destructive">{error}</p>}

        <div className="mt-6">
          <ActionBar>
            {current > 0 && (
              <Button variant="outline" onClick={() => onStepChange(current - 1)} disabled={busy}>Back</Button>
            )}
            <Button variant={last ? "cta" : "default"} onClick={next} disabled={busy}>
              {busy ? "Working…" : last ? finishLabel : "Next"}
            </Button>
          </ActionBar>
          <ActionBarSpacer />
        </div>
      </div>
    </div>
  );
}
