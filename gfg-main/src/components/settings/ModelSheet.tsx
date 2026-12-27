import { useEffect, useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import { api, type AIModel, type AIWanted } from '@/api';
import { Button } from '@/components/ui/button';
import { FilterChips } from '@/components/ui/filter-chips';
import { Input } from '@/components/ui/input';
import { ListGroup, ListRow } from '@/components/ui/list-row';
import { Sheet } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { errorText } from '@/lib/format';

const PAGE = 60;

interface ModelSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  wanted: AIWanted;
  service: string;
  onPick: (model: string) => void;
}

/** The models the chosen service offers right now. */
export function ModelSheet({ open, onOpenChange, wanted, service, onPick }: ModelSheetProps) {
  const { provider, baseUrl, apiKey, model } = wanted;
  const [models, setModels] = useState<AIModel[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [find, setFind] = useState('');
  const [show, setShow] = useState('all');
  const [most, setMost] = useState(PAGE);

  useEffect(() => {
    if (!open) return;
    let current = true;
    setModels(null);
    setError(null);
    setFind('');
    setMost(PAGE);
    api.getAIModels({ provider, baseUrl, apiKey }).then(
      (r) => { if (current) { setModels(r.models); setShow((s) => (s === 'free' && !r.models.some((m) => m.free) ? 'all' : s)); } },
      (e) => { if (current) setError(errorText(e)); },
    );
    return () => { current = false; };
  }, [open, provider, baseUrl, apiKey, tries]);

  const pick = (id: string) => { onPick(id); onOpenChange(false); };
  const words = find.trim().toLowerCase();
  const free = (models || []).filter((m) => m.free);
  const saysPrices = (models || []).some((m) => m.free !== null);
  const shown = (show === 'free' ? free : models || []).filter((m) => !words || `${m.name} ${m.id}`.toLowerCase().includes(words));
  const typed = find.trim();
  const own = typed && !(models || []).some((m) => m.id.toLowerCase() === words);

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Choose a model" description={`What ${service} offers now.`}>
      <div className="space-y-3">
        <Input type="search" aria-label="Find a model, or type its name" placeholder="Find a model, or type its name" value={find} onChange={(e) => { setFind(e.target.value); setMost(PAGE); }} />
        {free.length > 0 && (
          <FilterChips label="Which models" value={show} onChange={(v) => { setShow(v as string); setMost(PAGE); }} chips={[{ value: 'all', label: 'All', count: models!.length }, { value: 'free', label: 'Free', count: free.length }]} />
        )}
        {show === 'free' && free.length > 0 && <p className="text-xs text-muted-foreground">Free models have daily limits and can be busy.</p>}
        {models && models.length > 0 && !saysPrices && <p className="text-xs text-muted-foreground">{service} doesn’t say here which models are free. Its website has the prices.</p>}

        {error && (
          <div role="alert" className="space-y-3 rounded-xl border border-border bg-card p-4">
            <p className="text-sm text-foreground">{error}</p>
            <Button type="button" variant="outline" onClick={() => setTries(tries + 1)}><RefreshCw /> Try again</Button>
          </div>
        )}
        {!models && !error && <div role="status" aria-label="Loading the models" className="space-y-2">{[1, 2, 3, 4, 5].map((n) => <Skeleton key={n} className="h-14 w-full" />)}</div>}

        {own && <ListGroup><ListRow title={<span className="whitespace-normal [overflow-wrap:anywhere]">Use “{typed}”</span>} onClick={() => pick(typed)} /></ListGroup>}
        {shown.length > 0 && (
          <ListGroup>
            {shown.slice(0, most).map((m) => (
              <ListRow
                key={m.id}
                title={<span className="whitespace-normal [overflow-wrap:anywhere]">{m.name}</span>}
                subtitle={m.name !== m.id ? m.id : undefined}
                trailing={(m.free || m.id === model) && (
                  <span className="flex items-center gap-2 text-xs font-medium text-success">
                    {m.free && 'Free'}
                    {m.id === model && <Check aria-label="Chosen" className="h-4 w-4 text-foreground" />}
                  </span>
                )}
                onClick={() => pick(m.id)}
              />
            ))}
          </ListGroup>
        )}
        {models && shown.length === 0 && !own && <p className="text-sm text-muted-foreground">This service lists no models that write text. Type a model’s name above.</p>}
        {shown.length > most && <Button type="button" variant="outline" className="w-full" onClick={() => setMost(most + PAGE)}>Show more</Button>}
      </div>
    </Sheet>
  );
}
