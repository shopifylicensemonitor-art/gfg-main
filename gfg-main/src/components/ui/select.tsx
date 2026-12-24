import * as React from "react";
import { cn } from "@/lib/utils";

/** The browser's own select, styled: phones open their own picker. 44px tall on phones. */
export const Select = React.forwardRef<HTMLSelectElement, React.ComponentPropsWithoutRef<"select">>(({ className, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      "flex h-11 w-full rounded-control border border-input bg-background px-3 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 lg:h-10 md:text-sm",
      className,
    )}
    {...props}
  />
));
Select.displayName = "Select";
