import { useState, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { Search, Users } from 'lucide-react';
import { api, type Account, type ContactListInfo } from '@/api';
import { listLabel } from '@/components/campaigns/actions';
import type { CampaignDraft } from '@/components/campaigns/draft';
import { SendFrom } from '@/components/campaigns/SendFrom';
import { Button } from '@/components/ui/button';
import { Choice } from '@/components/ui/choice';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { ListGroup } from '@/components/ui/list-row';
import { showError, toast } from '@/hooks/use-toast';
import type { ChangeDraft } from '@/hooks/useCampaignDraft';
import { count } from '@/lib/format';

const MANY_LISTS = 6;

/** How good a list's addresses are, e.g. "120 contacts, 3 invalid (left out), 40 not checked". */
function listDetail(l: ContactListInfo): string {
  const { invalid = 0, risky = 0, unchecked = 0 } = l;
  return [
    count(l.count, 'contact'),
    invalid > 0 && `${invalid.toLocaleString()} invalid (left out)`,
    risky > 0 && `${risky.toLocaleString()} risky`,
    unchecked > 0 && (unchecked === l.count ? 'not checked yet' : `${unchecked.toLocaleString()} not checked`),
  ].filter(Boolean).join(', ');
}

/** Look every address of a list up, and say what came out. */
export function CheckAddresses({ list, onDone }: { list: string; onDone: () => Promise<void> }) {
  const [checking, setChecking] = useState(false);
  const check = async () => {
    setChecking(true);
    try {
      const { summary } = await api.verifyContactList(list);
      await onDone();
      const bad = [summary.invalid && `${summary.invalid.toLocaleString()} invalid, left out`, summary.risky && `${summary.risky.toLocaleString()} risky`].filter(Boolean).join(', ');
      toast({ title: 'Addresses checked', description: bad || 'All of them look fine.' });
    } catch (e) {
      showError(e);
    }
    setChecking(false);
  };
  return <Button type="button" size="sm" variant="outline" className="shrink-0" disabled={checking} onClick={check}>{checking ? 'Checking…' : 'Check addresses'}</Button>;
}

interface BasicsProps {
  draft: CampaignDraft;
  onChange: ChangeDraft;
  lists: ContactListInfo[];
  accounts: Account[];
  /** People who came with the campaign itself, not from one of your lists. */
  imported: number;
  /** Already launched: who gets it is settled. */
  launched: boolean;
  nameRef: RefObject<HTMLInputElement>;
  nameMissing: boolean;
  onChecked: () => Promise<void>;
}

/** The first step: its name, who gets it, and which mailboxes it goes out from. */
export function Basics({ draft, onChange, lists, accounts, imported, launched, nameRef, nameMissing, onChecked }: BasicsProps) {
  const [find, setFind] = useState('');
  const chosen = lists.find((l) => l.list_name === draft.contact_list);
  const shown = lists.filter((l) => l === chosen || l.list_name.toLowerCase().includes(find.trim().toLowerCase()));

  return (
    <div className="space-y-7">
      <div>
        <label htmlFor="campaign-name" className="text-sm font-medium text-foreground">Name</label>
        <Input
          ref={nameRef}
          id="campaign-name"
          className="mt-1.5"
          value={draft.name}
          maxLength={200}
          autoComplete="off"
          onChange={(e) => onChange({ name: e.target.value })}
          placeholder="Shop owners, March"
          aria-invalid={nameMissing}
          aria-describedby="campaign-name-hint"
        />
        {nameMissing
          ? <p id="campaign-name-hint" role="alert" className="mt-1.5 text-sm text-destructive">Give the campaign a name first.</p>
          : <p id="campaign-name-hint" className="mt-1.5 text-xs text-muted-foreground">Only you see this.</p>}
      </div>

      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-foreground">Who gets it</legend>
        {launched ? (
          <p className="rounded-xl border border-border bg-card px-4 py-3 text-sm text-foreground">
            {listLabel(draft.contact_list) || 'The people it was launched to'}
            <span className="mt-0.5 block text-xs text-muted-foreground">This can’t change after launch.</span>
          </p>
        ) : lists.length === 0 && imported === 0 ? (
          <EmptyState icon={Users} title="No contacts yet" description="Import a spreadsheet or paste addresses. Your draft is saved meanwhile." action={<Button asChild variant="outline"><Link to="/contacts?import=1">Import contacts</Link></Button>} />
        ) : (
          <>
            {lists.length > MANY_LISTS && (
              <div className="relative mb-2">
                <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a list" aria-label="Find a list" className="pl-9" />
              </div>
            )}
            <ListGroup className="max-h-[22rem] overflow-y-auto">
              {imported > 0 && !chosen && draft.contact_list && (
                <Choice name="campaign-list" checked onChange={() => {}} title={listLabel(draft.contact_list)} detail={`${count(imported, 'person', 'people')} who came with this campaign`} />
              )}
              {shown.map((l) => (
                <Choice key={l.list_name} name="campaign-list" checked={l === chosen} onChange={() => onChange({ contact_list: l.list_name })} title={l.list_name} detail={listDetail(l)} />
              ))}
              {shown.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground">No list has “{find.trim()}” in its name.</p>}
            </ListGroup>
            {chosen && (chosen.unchecked ?? 0) > 0 && (
              <div className="mt-2 flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                <p className="text-xs text-muted-foreground">Addresses that don’t exist bounce, and bounces hurt your mailboxes.</p>
                <CheckAddresses list={chosen.list_name} onDone={onChecked} />
              </div>
            )}
          </>
        )}
      </fieldset>

      <SendFrom accounts={accounts} picked={draft.sender_ids} onChange={(sender_ids) => onChange({ sender_ids })} />
    </div>
  );
}
