import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Ban, ChevronRight, UserPlus, Users } from 'lucide-react';
import { api, type ContactListInfo } from '@/api';
import { AppShell } from '@/components/AppShell';
import { SEO } from '@/components/SEO';
import { AddPeople } from '@/components/contacts/AddPeople';
import { DoNotContact } from '@/components/contacts/DoNotContact';
import { ListPeople } from '@/components/contacts/ListPeople';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ListGroup } from '@/components/ui/list-row';
import { PageHeader } from '@/components/ui/page-header';
import { SkeletonRows } from '@/components/ui/skeleton';
import { useLive } from '@/hooks/useLive';
import { count } from '@/lib/format';
import { cn } from '@/lib/utils';

const get = async () => {
  const [lists, blocked] = await Promise.all([api.getContactLists(), api.getSuppressions('', 1)]);
  return { lists, blocked: blocked.total };
};

function health({ count: all, valid, risky, invalid, unchecked }: ContactListInfo) {
  if (unchecked === all) return 'Not checked yet';
  return [[valid, 'valid'], [risky, 'risky'], [invalid, 'invalid'], [unchecked, 'not checked']]
    .filter(([n]) => n).map(([n, word]) => `${n.toLocaleString()} ${word}`).join(', ');
}

function Row({ to, open, title, detail, people, icon: Icon = Users }: { to: string; open: boolean; title: string; detail: string; people: number; icon?: typeof Users }) {
  return (
    <Link
      to={to}
      aria-current={open ? 'true' : undefined}
      className={cn('flex min-h-[60px] items-center gap-3 px-4 py-3 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', open && 'lg:bg-primary/10 lg:hover:bg-primary/10')}
    >
      <Icon aria-hidden="true" className="h-5 w-5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-medium text-foreground lg:text-sm">{title}</span>
        <span className="block text-sm text-muted-foreground lg:text-xs">{detail}</span>
      </span>
      <span className="text-sm tabular-nums text-muted-foreground"><span className="sr-only">People: </span>{people.toLocaleString()}</span>
      <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground lg:hidden" />
    </Link>
  );
}

/** Your lists, and beside them (or on its own on a phone) the one you opened. */
export default function Contacts() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const name = params.get('list');
  const blocked = params.get('show') === 'blocked';
  const isOpen = name !== null || blocked;
  const [adding, setAdding] = useState(false);
  const { data, error, reload } = useLive(get);
  const info = data?.lists.find((l) => l.list_name === name);

  // The + menu and other pages come here with ?import=1.
  useEffect(() => {
    if (params.get('import') !== '1') return;
    setAdding(true);
    setParams((now) => { const next = new URLSearchParams(now); next.delete('import'); return next; }, { replace: true });
  }, [params, setParams]);
  useEffect(() => { if (isOpen) window.scrollTo(0, 0); }, [isOpen, name]);

  const added = useCallback(async (list: string) => {
    await reload();
    navigate(`/contacts?list=${encodeURIComponent(list)}`);
  }, [reload, navigate]);

  return (
    <AppShell>
      <SEO title="Contacts" description="The people you email, in lists." noindex />
      <div className={cn('mb-5', isOpen && 'hidden lg:block')}>
        <PageHeader title="Contacts" description="The people you email, in lists." primaryAction={<Button onClick={() => setAdding(true)}><UserPlus /> Add people</Button>} />
      </div>

      {!data && (error
        ? <EmptyState icon={AlertTriangle} title="Couldn’t load your lists" description={error} action={<Button variant="outline" onClick={reload}>Try again</Button>} />
        : <SkeletonRows />)}

      {data && (
        <div className="lg:grid lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:items-start lg:gap-6">
          <nav aria-label="Lists" data-keep-scroll="lists" className={cn('space-y-4 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto', isOpen && 'hidden lg:block')}>
            {data.lists.length === 0
              ? <EmptyState icon={Users} title="No lists yet" description="Upload a spreadsheet, paste addresses or add someone by hand." />
              : (
                <ListGroup>
                  {data.lists.map((l) => <Row key={l.list_name} to={`/contacts?list=${encodeURIComponent(l.list_name)}`} open={l.list_name === name} title={l.list_name} detail={health(l)} people={l.count} />)}
                </ListGroup>
              )}
            <ListGroup>
              <Row to="/contacts?show=blocked" open={blocked} title="Do not contact" detail="Campaigns skip them" people={data.blocked} icon={Ban} />
            </ListGroup>
          </nav>

          {blocked ? <DoNotContact onChanged={reload} />
            : info ? <ListPeople key={info.list_name} info={info} onAdd={() => setAdding(true)} onChanged={reload} onDeleted={() => { navigate('/contacts', { replace: true }); reload(); }} />
            : name !== null ? <EmptyState icon={Users} title={`There’s no list called “${name}”`} description={`You have ${count(data.lists.length, 'list')}.`} action={<Button asChild variant="outline"><Link to="/contacts">See all lists</Link></Button>} />
            : <div className="hidden min-h-[16rem] items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted-foreground lg:flex">Choose a list to see who’s on it</div>}
        </div>
      )}

      <AddPeople open={adding} onOpenChange={setAdding} lists={data?.lists ?? []} list={info?.list_name ?? null} onAdded={added} />
    </AppShell>
  );
}
