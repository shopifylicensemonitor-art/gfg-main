import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Sheet. Phones: slides up from the bottom, full width, with room for the
 * home bar. From tablet up: a side panel on the right ("side") or a centred
 * pop-up ("center"). Focus is trapped inside and Escape closes it.
 */
export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** Where it opens on larger screens. */
  desktop?: "side" | "center";
  children: React.ReactNode;
  /** Buttons pinned at the bottom of the sheet. */
  footer?: React.ReactNode;
  className?: string;
}

export function Sheet({ open, onOpenChange, title, description, desktop = "side", children, footer, className }: SheetProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[90] bg-black/60 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          className={cn(
            "sheet-surface fixed z-[91] flex flex-col bg-background text-foreground shadow-2xl outline-none",
            "data-[state=open]:animate-in data-[state=closed]:animate-out duration-200",
            // Phone: bottom sheet
            "inset-x-0 bottom-0 max-h-[90dvh] rounded-t-2xl",
            "data-[state=open]:slide-in-from-bottom data-[state=closed]:slide-out-to-bottom",
            desktop === "side"
              ? "md:inset-y-0 md:left-auto md:right-0 md:bottom-auto md:h-full md:max-h-none md:w-[440px] md:rounded-none md:border-t-0 md:border-l md:data-[state=open]:slide-in-from-right md:data-[state=closed]:slide-out-to-right"
              : "md:inset-auto md:left-1/2 md:top-1/2 md:w-full md:max-w-lg md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-xl md:border md:data-[state=open]:slide-in-from-bottom-4 md:data-[state=open]:fade-in-0",
            className,
          )}
        >
          {/* Grab handle (phones) */}
          <div aria-hidden="true" className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/30 md:hidden" />
          <div className="flex items-start justify-between gap-3 px-4 pt-3 pb-2 sm:px-5 md:pt-5">
            <div className="min-w-0">
              <DialogPrimitive.Title className="break-words text-lg font-semibold text-foreground">{title}</DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="mt-0.5 text-sm text-muted-foreground">{description}</DialogPrimitive.Description>
              ) : (
                <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
              )}
            </div>
            <DialogPrimitive.Close
              aria-label="Close"
              className="group -mr-2 -mt-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-muted group-hover:bg-accent"><X className="h-4 w-4" /></span>
            </DialogPrimitive.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 sm:px-5">{children}</div>
          {footer && (
            <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-border px-4 pt-3 pb-[calc(0.75rem+var(--safe-area-bottom))] sm:flex-row sm:justify-end sm:px-5">
              {footer}
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
