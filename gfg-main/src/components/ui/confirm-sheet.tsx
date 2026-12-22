import * as React from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";

/**
 * Confirm sheet for Delete, Disconnect, Clear and the like. Says what will
 * happen in plain words; the confirm button names the action. While the action
 * runs the buttons are disabled; an error keeps the sheet open.
 */
export interface ConfirmSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** What happens, and whether it can be undone. */
  message: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => Promise<void> | void;
}

export function ConfirmSheet({
  open, onOpenChange, title, message, confirmLabel, cancelLabel = "Cancel", destructive = true, onConfirm,
}: ConfirmSheetProps) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => { if (!open) { setBusy(false); setError(null); } }, [open]);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => { if (!busy) onOpenChange(o); }}
      title={title}
      desktop="center"
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>{cancelLabel}</Button>
          <Button variant={destructive ? "destructive" : "default"} onClick={run} disabled={busy}>
            {busy ? "Working…" : confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm text-muted-foreground">{message}</div>
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    </Sheet>
  );
}
