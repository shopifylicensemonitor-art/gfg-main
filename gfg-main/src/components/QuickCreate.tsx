import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { CREATE_ACTIONS } from '@/lib/navigation';
import { Sheet } from '@/components/ui/sheet';

/**
 * Phones and tablets: a round + button above the bottom tabs that opens
 * "New campaign / Quick send / Import contacts". Hidden while a page shows its
 * own pinned action bar, so the two never overlap.
 */
export function QuickCreate() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Create"
        aria-haspopup="dialog"
        className="quick-create-fab fixed right-4 z-[70] flex h-14 w-14 items-center justify-center rounded-full peak-gradient-bg text-white shadow-lg shadow-primary/30 transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background lg:hidden bottom-[calc(var(--bottom-tabs-height)+var(--safe-area-bottom)+1rem)]"
      >
        <Plus className="h-6 w-6" />
      </button>

      <Sheet open={open} onOpenChange={setOpen} title="Create" desktop="center">
        <ul className="-mx-1 space-y-1 pb-[var(--safe-area-bottom)]">
          {CREATE_ACTIONS.map(({ label, hint, icon: Icon, to }) => (
            <li key={to}>
              <button
                type="button"
                onClick={() => { setOpen(false); navigate(to); }}
                className="flex w-full items-center gap-3 rounded-control px-3 py-3 text-left hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary dark:text-accent">
                  <Icon className="h-5 w-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-foreground">{label}</span>
                  <span className="block text-xs text-muted-foreground">{hint}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}
