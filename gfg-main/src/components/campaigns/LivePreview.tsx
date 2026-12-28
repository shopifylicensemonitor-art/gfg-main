import { useState } from 'react';
import { ChevronLeft, ChevronRight, Shuffle } from 'lucide-react';
import type { SamplePerson } from '@/api';
import { EmailPreview } from '@/components/campaigns/EmailPreview';
import { Button } from '@/components/ui/button';
import { hasChoices, parseFields, personalise } from '@/lib/personalise';

const MADE_UP: SamplePerson[] = [
  { email: 'john@example.com', fields: { first_name: 'John', store_name: 'John’s Shop' } },
  { email: 'jane@example.com', fields: { first_name: 'Jane', store_name: 'Jane’s Boutique' } },
];

export interface LivePreviewProps {
  subject: string;
  html: string;
  people: SamplePerson[];
  /** The mailbox it comes from; {{brand}} is its name. */
  sender?: { email: string; send_as?: string; display_name: string };
  note?: string;
}

/** The email as you write it, the way a few people from the list will get it. */
export function LivePreview({ subject, html, people, sender, note }: LivePreviewProps) {
  const [index, setIndex] = useState(0);
  const [turn, setTurn] = useState(0);
  const shown = people.length > 0 ? people : MADE_UP;
  const person = shown[index % shown.length];

  // The same word choices until you ask for others, so nothing jumps around while you type.
  let choice = turn;
  const fill = (text: string) => personalise(text, person.email, { ...parseFields(person.fields), unsubscribe_link: '#' }, sender?.display_name, (options) => choice++ % options);

  return (
    <div className="space-y-2">
      <div className="flex min-h-10 items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{people.length > 0 ? 'With people from your list' : 'With made-up people'}</p>
        <div className="flex shrink-0 gap-1">
          {hasChoices(`${subject} ${html}`) && <Button type="button" size="icon" variant="ghost" aria-label="Show other word choices" title="Show other word choices" onClick={() => setTurn(turn + 1)}><Shuffle /></Button>}
          <Button type="button" size="icon" variant="ghost" aria-label="Previous person" onClick={() => setIndex((index + shown.length - 1) % shown.length)}><ChevronLeft /></Button>
          <Button type="button" size="icon" variant="ghost" aria-label="Next person" onClick={() => setIndex((index + 1) % shown.length)}><ChevronRight /></Button>
        </div>
      </div>
      <EmailPreview subject={fill(subject)} html={fill(html)} to={person.email} from={sender?.send_as || sender?.email} note={note} />
    </div>
  );
}
