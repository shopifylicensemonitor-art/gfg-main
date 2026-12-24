import * as React from "react";
import { cn } from "@/lib/utils";

export interface ChoiceProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "title" | "type"> {
  /** One of several (radio), or on and off by itself (checkbox). */
  type?: "radio" | "checkbox";
  title: React.ReactNode;
  detail?: React.ReactNode;
}

/** An option to pick: the whole row can be tapped. Several go together in a ListGroup. */
export function Choice({ type = "radio", title, detail, className, disabled, ...props }: ChoiceProps) {
  return (
    <label
      className={cn(
        "flex min-h-[56px] items-start gap-3 px-3 py-3 sm:px-4",
        "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-ring",
        disabled ? "opacity-60" : "cursor-pointer hover:bg-muted/40",
        className,
      )}
    >
      <input type={type} disabled={disabled} className="mt-0.5 h-5 w-5 shrink-0 accent-primary outline-none" {...props} />
      <span className="min-w-0 flex-1">
        <span className="block break-words text-sm font-medium text-foreground">{title}</span>
        {detail && <span className="mt-0.5 block break-words text-xs text-muted-foreground">{detail}</span>}
      </span>
    </label>
  );
}
