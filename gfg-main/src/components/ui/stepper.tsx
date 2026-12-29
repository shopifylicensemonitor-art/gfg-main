import * as React from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ActionBar, ActionBarSpacer } from "@/components/ui/action-bar";
import { Sheet } from "@/components/ui/sheet";

export interface StepDef {
  id: string;
  title: string;
  /** Short line under the title in the list of steps. */
  hint?: string;
}

export interface StepperProps {
  steps: StepDef[];
  current: number;
  onStepChange: (index: number) => void;
  /** The furthest step that can be opened from the list. Usually the current one. */
  reachable?: number;
  /** The current step's form. */
  children: React.ReactNode;
  /** Shown beside the form on wide screens, e.g. a preview. */
  aside?: React.ReactNode;
  /** Stops Next with an error message, or with false when the form itself shows what's wrong. null goes on. */
  validate?: (index: number) => string | false | null;
  /** Label of the last step's button, e.g. "Launch". */
  finishLabel?: string;
  onFinish?: () => void;
  finishDisabled?: boolean;
  busy?: boolean;
  className?: string;
}

function StepList({ steps, current, reachable, onPick }: { steps: StepDef[]; current: number; reachable: number; onPick: (index: number) => void }) {
  return (
    <ol className="space-y-1">
      {steps.map((s, i) => {
        const done = i < current;
        const here = i === current;
        return (
          <li key={s.id}>
            <button
              type="button"
              disabled={i > reachable}
              onClick={() => onPick(i)}
              aria-current={here ? "step" : undefined}
              className={cn(
                "flex w-full items-start gap-3 rounded-control px-3 py-2 text-left transition-colors",
                here ? "bg-primary/10" : "hover:bg-muted/50 disabled:hover:bg-transparent",
                "disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              )}
            >
              <span className={cn(
                "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                done ? "bg-primary text-primary-foreground" : here ? "border-2 border-primary text-link" : "border border-border text-muted-foreground",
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
  );
}

/**
 * Stepper. Phones: one step per screen under a "Step 2 of 5" line that opens
 * the list of steps, with Back and Next pinned at the bottom. Desktop: the steps
 * on the left, the form beside them.
 */
export function Stepper({
  steps, current, onStepChange, reachable = current, children, aside, validate, finishLabel = "Finish", onFinish, finishDisabled = false, busy = false, className,
}: StepperProps) {
  const [error, setError] = React.useState<string | null>(null);
  const [listOpen, setListOpen] = React.useState(false);
  const last = current === steps.length - 1;
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  const furthest = Math.max(current, reachable);

  // When the step changes (not on first load), go to its heading: the screen
  // starts at the top and screen readers announce it.
  const firstRender = React.useRef(true);
  React.useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    headingRef.current?.focus();
    setError(null);
  }, [current]);

  const next = () => {
    const problem = validate ? validate(current) : null;
    setError(problem || null);
    if (problem !== null) return;
    if (last) onFinish?.();
    else onStepChange(current + 1);
  };

  const pct = Math.round(((current + 1) / steps.length) * 100);

  return (
    <div className={cn("md:grid md:grid-cols-[190px_minmax(0,1fr)] md:gap-8", aside && "xl:grid-cols-[180px_minmax(0,1fr)_300px]", className)}>
      <nav aria-label="Steps" className="hidden md:block">
        <div className="sticky top-24">
          <StepList steps={steps} current={current} reachable={furthest} onPick={onStepChange} />
        </div>
      </nav>

      <div className="min-w-0 max-w-2xl">
        {/* Phones: where you are; tap it to go to another step */}
        <div className="mb-3 md:hidden">
          <button
            type="button"
            onClick={() => setListOpen(true)}
            aria-haspopup="dialog"
            className="-my-1.5 flex items-center gap-1 text-sm font-medium text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Step {current + 1} of {steps.length} <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <div className="h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <Sheet open={listOpen} onOpenChange={setListOpen} title="Steps">
          <StepList steps={steps} current={current} reachable={furthest} onPick={(i) => { setListOpen(false); onStepChange(i); }} />
        </Sheet>

        <h2 ref={headingRef} tabIndex={-1} className="scroll-mt-32 text-lg font-semibold text-foreground outline-none">
          {steps[current]?.title}
        </h2>
        <div className="mt-4">{children}</div>

        <div className="mt-6">
          <ActionBar error={error}>
            {current > 0 && (
              <Button variant="outline" onClick={() => onStepChange(current - 1)} disabled={busy}>Back</Button>
            )}
            <Button variant={last ? "cta" : "default"} onClick={next} disabled={busy || (last && finishDisabled)}>
              {busy ? "Working…" : last ? finishLabel : "Next"}
            </Button>
          </ActionBar>
          <ActionBarSpacer />
        </div>
      </div>

      {aside && <aside className="hidden xl:block"><div className="sticky top-24">{aside}</div></aside>}
    </div>
  );
}
