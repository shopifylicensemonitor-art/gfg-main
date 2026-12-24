import { useId, useState } from 'react';
import { Check, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { fillPlaceholders } from './placeholders';

const PEOPLE = [
  { name: 'Maya', store: 'Harbor Café', niche: 'coffee shop', email: 'maya@harborcafe.example' },
  { name: 'Omar', store: 'Atlas Gym', niche: 'gym', email: 'omar@atlasgym.example' },
  { name: 'Iris', store: 'Blue Door Books', niche: 'bookshop', email: 'iris@bluedoor.example' },
];

/** Pick a sample contact, change the text, and see the email they would get. Nothing is sent. */
export function PlaceholderDemo() {
  const id = useId();
  const [person, setPerson] = useState(PEOPLE[0]);
  const [subject, setSubject] = useState('A quick idea for {store}');
  const [body, setBody] = useState('Hi {name},\n\nI build websites for {niche} owners and had an idea for {store}. Could I send you a short example?\n\nAda');
  const [sentTo, setSentTo] = useState<string[]>([]);
  const sent = sentTo.includes(person.email);

  const filled = (text: string) => fillPlaceholders(text, person).map((part, i) => (
    part.filled ? <mark key={i} className="rounded bg-link/20 px-0.5 text-foreground">{part.text}</mark> : part.text
  ));

  return (
    <div className="grid overflow-hidden rounded-xl border border-border bg-card lg:grid-cols-2">
      <div className="space-y-4 p-4 sm:p-6">
        <div role="group" aria-label="Sample contact" className="grid grid-cols-3 gap-1 rounded-control bg-muted p-1">
          {PEOPLE.map((p) => (
            <button
              key={p.email}
              type="button"
              aria-pressed={p === person}
              onClick={() => setPerson(p)}
              className={cn(
                'h-11 rounded-md text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9',
                p === person ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {p.name}
            </button>
          ))}
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${id}-subject`} className="text-sm font-medium text-foreground">Subject</label>
          <Input id={`${id}-subject`} value={subject} onChange={(e) => setSubject(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${id}-body`} className="text-sm font-medium text-foreground">Message</label>
          <Textarea id={`${id}-body`} value={body} onChange={(e) => setBody(e.target.value)} rows={7} className="resize-none" />
        </div>
        <p className="text-sm text-muted-foreground">
          Placeholders for these contacts: <code>{'{name}'}</code>, <code>{'{store}'}</code> and <code>{'{niche}'}</code>.
        </p>
      </div>

      <div className="flex flex-col gap-5 border-t border-border bg-background p-4 sm:p-6 lg:border-l lg:border-t-0">
        <div className="min-w-0 flex-1 text-sm">
          <p className="break-words text-muted-foreground">To {person.email}</p>
          <p className="mt-1 break-words text-base font-semibold text-foreground">{filled(subject)}</p>
          <p className="mt-4 whitespace-pre-wrap break-words leading-relaxed text-foreground">{filled(body)}</p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <Button variant="outline" disabled={sent} onClick={() => setSentTo([...sentTo, person.email])}>
            {sent ? <Check /> : <Send />} Pretend to send
          </Button>
          <p role="status" className="text-sm text-muted-foreground">{sent && `Done. ${person.name} got nothing, this is only a demo.`}</p>
        </div>
      </div>
    </div>
  );
}
