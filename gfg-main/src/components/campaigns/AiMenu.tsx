import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ListPlus, PenLine, Shuffle, Sparkles, Wand2 } from 'lucide-react';
import { api } from '@/api';
import type { Email } from '@/components/campaigns/draft';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ListGroup, ListRow } from '@/components/ui/list-row';
import { Sheet } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { showError } from '@/hooks/use-toast';
import { hasText } from '@/lib/emailHtml';
import { parseFields } from '@/lib/personalise';

export interface AiMenuProps {
  email: Email;
  /** 0 is the first email. */
  followUp: number;
  /** Someone from the list, so the AI knows which details it can use. */
  person?: { fields?: unknown };
  /** Put the AI's text in the email; `said` tells the user what changed. */
  onReplace: (change: Partial<Email>, said: string) => void;
}

/** The AI helpers for one email: write it, improve it, vary the wording, or think of subjects. */
export function AiMenu({ email, followUp, person, onReplace }: AiMenuProps) {
  const [working, setWorking] = useState(false);
  const [sheet, setSheet] = useState<'write' | 'subjects' | 'key' | null>(null);
  const [wish, setWish] = useState('');
  const [subjects, setSubjects] = useState<string[]>([]);
  const written = hasText(email.body_html);
  // A follow-up answers in the same conversation, so its subject stays as you left it.
  const subjectToo = (subject?: string) => (followUp === 0 && subject ? { subject } : {});

  const work = async (job: () => Promise<void>) => {
    setWorking(true);
    try {
      const { configured } = await api.getAIConfig();
      if (configured) await job();
      else setSheet('key');
    } catch (e) {
      showError(e);
    }
    setWorking(false);
  };

  const write = () => work(async () => {
    const stage = followUp === 0 ? 'initial' : followUp === 1 ? 'followup_1' : 'followup_2';
    const r = await api.aiGenerate({ prompt: wish, stage, contactFields: parseFields(person?.fields) as Record<string, string> });
    setSheet(null);
    onReplace({ body_html: r.body_html, ...subjectToo(r.subject) }, 'Written by AI. Read it through before you send it');
  });
  const improve = () => work(async () => {
    const r = await api.aiRewrite({ subject: email.subject, body: email.body_html, instruction: 'Make it clearer and more natural. Keep the meaning, the length, the links and every {{placeholder}}.' });
    onReplace({ body_html: r.body_html, ...subjectToo(r.subject) }, 'Improved by AI');
  });
  const vary = () => work(async () => {
    const r = await api.aiSpintax(email.body_html);
    onReplace({ body_html: r.spintax }, 'Word choices added. Each person gets one of each');
  });
  const suggest = () => work(async () => {
    const r = await api.aiSubjects(email.body_html, 5);
    setSubjects(r.subjects || []);
    setSheet('subjects');
  });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" size="sm" variant="outline" disabled={working}><Sparkles /> {working ? 'Working…' : 'AI'}</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem className="gap-2" onSelect={() => work(async () => setSheet('write'))}><PenLine className="h-4 w-4" /> Write it for me</DropdownMenuItem>
          <DropdownMenuItem className="gap-2" disabled={!written} onSelect={improve}><Wand2 className="h-4 w-4" /> Improve the text</DropdownMenuItem>
          <DropdownMenuItem className="gap-2" disabled={!written} onSelect={vary}><Shuffle className="h-4 w-4" /> Vary the wording</DropdownMenuItem>
          {followUp === 0 && <DropdownMenuItem className="gap-2" disabled={!written} onSelect={suggest}><ListPlus className="h-4 w-4" /> Suggest subjects</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>

      <Sheet
        open={sheet === 'write'}
        onOpenChange={(o) => setSheet(o ? 'write' : null)}
        title="Write it for me"
        description="It follows the rules you saved under AI & rules."
        footer={<Button disabled={working || !wish.trim()} onClick={write}>{working ? 'Writing…' : 'Write the email'}</Button>}
      >
        <label htmlFor="ai-wish" className="text-sm font-medium text-foreground">What should this email say?</label>
        <Textarea id="ai-wish" rows={5} className="mt-1.5" value={wish} onChange={(e) => setWish(e.target.value)} placeholder="Offer shop owners a free check of their product photos, and ask for a 10-minute call." />
        {(written || (followUp === 0 && email.subject)) && <p className="mt-2 text-xs text-muted-foreground">This replaces what you have now. You can undo it.</p>}
      </Sheet>

      <Sheet open={sheet === 'subjects'} onOpenChange={(o) => setSheet(o ? 'subjects' : null)} title="Suggested subjects" description="Tap one to use it.">
        {subjects.length === 0 ? <p className="text-sm text-muted-foreground">The AI had no suggestions. Try again with more text in the email.</p> : (
          <ListGroup>
            {subjects.map((s) => <ListRow key={s} title={<span className="whitespace-normal">{s}</span>} onClick={() => { setSheet(null); onReplace({ subject: s }, 'Subject changed'); }} />)}
          </ListGroup>
        )}
      </Sheet>

      <Sheet open={sheet === 'key'} onOpenChange={(o) => setSheet(o ? 'key' : null)} title="Connect an AI key first" desktop="center" footer={<Button asChild><Link to="/settings/ai">Open AI settings</Link></Button>}>
        <p className="text-sm text-muted-foreground">The AI helpers use your own key, so you only pay for what you use. Add it once under Settings and they work everywhere.</p>
      </Sheet>
    </>
  );
}
