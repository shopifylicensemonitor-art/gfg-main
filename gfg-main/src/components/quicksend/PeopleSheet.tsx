import { useEffect, useMemo, useState } from 'react';
import { Download, ExternalLink, Search, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FilterChips } from '@/components/ui/filter-chips';
import { Input } from '@/components/ui/input';
import { ListGroup, ListRow, type RowAction } from '@/components/ui/list-row';
import { Sheet } from '@/components/ui/sheet';
import { count } from '@/lib/format';
import { asCsv, isFreeMail, websiteOf, type Person } from '@/lib/quickPeople';
import { saveFile } from '@/lib/saveFile';

type Filter = 'all' | 'business' | 'free' | 'bad';
const PAGE = 50;

interface PeopleSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  people: Person[];
  onKeep: (people: Person[], said: string) => void;
}

/** Everyone on the list: find someone, take people off, or keep one kind of address. */
export function PeopleSheet({ open, onOpenChange, people, onKeep }: PeopleSheetProps) {
  const [filter, setFilter] = useState<Filter>('all');
  const [find, setFind] = useState('');
  const [most, setMost] = useState(PAGE);
  useEffect(() => { setMost(PAGE); }, [filter, find]);
  useEffect(() => { if (open) { setFilter('all'); setFind(''); } }, [open]);

  const groups = useMemo(() => ({
    all: people,
    business: people.filter((p) => p.ok && !isFreeMail(p.email)),
    free: people.filter((p) => p.ok && isFreeMail(p.email)),
    bad: people.filter((p) => !p.ok),
  }), [people]);
  const wanted = find.trim().toLowerCase();
  const shown = groups[filter].filter((p) => !wanted || [p.email, p.fields.first_name, p.fields.store_name].some((v) => v?.toLowerCase().includes(wanted)));
  const chips = [
    { value: 'all', label: 'All', count: people.length },
    { value: 'business', label: 'Business', count: groups.business.length },
    ...(groups.free.length > 0 ? [{ value: 'free', label: 'Gmail, Yahoo…', count: groups.free.length }] : []),
    ...(groups.bad.length > 0 ? [{ value: 'bad', label: 'Not working', count: groups.bad.length }] : []),
  ];

  const actions = (p: Person): RowAction[] => {
    const site = websiteOf(p);
    return [
      ...(site ? [{ label: 'Visit website', icon: ExternalLink, onSelect: () => { window.open(site, '_blank', 'noopener'); } }] : []),
      { label: 'Take off the list', icon: Trash2, destructive: true, onSelect: () => onKeep(people.filter((o) => o !== p), `${p.email} taken off`) },
    ];
  };

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="People on the list"
      footer={
        <>
          <Button variant="outline" onClick={() => saveFile('quick-send-people.csv', asCsv(shown))} disabled={shown.length === 0}><Download /> Download as CSV</Button>
          {(filter === 'business' || filter === 'free') && shown.length > 0 && !wanted && (
            <Button onClick={() => onKeep(groups[filter], `Kept ${count(groups[filter].length, 'person', 'people')}`)}>Keep only these {shown.length.toLocaleString()}</Button>
          )}
          {filter === 'bad' && shown.length > 0 && !wanted && (
            <Button onClick={() => { onKeep(people.filter((p) => p.ok), `${count(shown.length, 'address', 'addresses')} taken off`); setFilter('all'); }}>Take {shown.length === 1 ? 'it' : `these ${shown.length.toLocaleString()}`} off</Button>
          )}
        </>
      }
    >
      <div className="space-y-3">
        <div className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find someone" aria-label="Find someone" className="pl-9" />
        </div>
        <FilterChips label="Which people" chips={chips} value={filter} onChange={(v) => setFilter(v as Filter)} />
        {shown.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Nobody here.</p> : (
          <ListGroup>
            {shown.slice(0, most).map((p) => (
              <ListRow
                key={p.email}
                title={p.email}
                subtitle={!p.ok ? <span className="text-destructive">Not a working address</span> : [p.fields.first_name, p.fields.store_name].filter(Boolean).join(', ')}
                actions={actions(p)}
              />
            ))}
          </ListGroup>
        )}
        {shown.length > most && <Button variant="outline" className="w-full" onClick={() => setMost(most + 100)}>Show more</Button>}
      </div>
    </Sheet>
  );
}
