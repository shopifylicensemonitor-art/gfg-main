import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';

/** Shown when an AI button needs a key that isn't there yet. */
export function AiKeySheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Connect an AI key first" desktop="center" footer={<Button asChild><Link to="/settings/ai">Open AI settings</Link></Button>}>
      <p className="text-sm text-muted-foreground">The AI helpers use your own key, so you only pay for what you use. Add it once under Settings and they work everywhere.</p>
    </Sheet>
  );
}
