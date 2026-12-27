import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Inbox as InboxIcon, RefreshCw, Search } from 'lucide-react';
import { api, type ReplyKind } from '@/api';
import { AppShell } from '@/components/AppShell';
import { SEO } from '@/components/SEO';
import { KINDS } from '@/components/inbox/kinds';
import { Message } from '@/components/inbox/Message';
import { ReplyList } from '@/components/inbox/ReplyList';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterChips } from '@/components/ui/filter-chips';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { SkeletonRows } from '@/components/ui/skeleton';
import { showError, toast } from '@/hooks/use-toast';
import { useFullPage } from '@/hooks/useFullPage';
import { useLive } from '@/hooks/useLive';
import { count } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useKept } from '@/lib/keepPlace';

const PAGE = 30;
/** The most the server gives at once. */
const MOST = 500;

/** Replies to your emails: the list, and beside it (or full screen on a phone) the one you opened. */
export default function Inbox() {
  const openId = Number(useParams().id) || null;
  const [params, setParams] = useSearchParams();
  const show = params.get('show') || 'all';
  const q = params.get('q') || '';
  const [typed, setTyped] = useState(q);
  const [most, setMost] = useKept('shown', PAGE);
  const [checking, setChecking] = useState(false);
  useFullPage(openId !== null);

  const get = useCallback(async () => {
    const [messages, summary] = await Promise.all([
      api.getInboxMessages({ limit: most + 1, q: q || undefined, unread: show === 'unread', sentiment: KINDS.some((k) => k.value === show) ? show as ReplyKind : undefined }),
      api.getInboxSummary(),
    ]);
    return { messages, summary };
  }, [most, q, show]);
  const { data, error, reload } = useLive(get);

  const filter = useCallback((next: { show?: string; q?: string }) => {
    setMost(PAGE);
    setParams((now) => {
      const p = new URLSearchParams(now);
      for (const [key, value] of Object.entries(next)) {
        if (value && value !== 'all') p.set(key, value);
        else p.delete(key);
      }
      return p;
    }, { replace: true });
  }, [setParams, setMost]);
  useEffect(() => {
    if (typed.trim() === q) return;
    const timer = setTimeout(() => filter({ q: typed.trim() }), 300);
    return () => clearTimeout(timer);
  }, [typed, q, filter]);

  // Back from a reply, the list is where you left it.
  const left = useRef(0);
  const before = useRef(openId);
  useLayoutEffect(() => {
    if (before.current === openId) return;
    before.current = openId;
    window.scrollTo(0, openId ? 0 : left.current);
  }, [openId]);

  const check = async () => {
    setChecking(true);
    try {
      const r = await api.syncInbox();
      await reload();
      if (r.failures.length > 0) toast({ variant: 'destructive', title: 'Couldn’t check every mailbox', description: r.failures.map((f) => `${f.account}: ${f.error}`).join(' ') });
      else toast({ title: r.newMessages > 0 ? count(r.newMessages, 'new reply', 'new replies') : 'No new replies' });
    } catch (e) {
      showError(e);
    }
    setChecking(false);
  };

  const summary = data?.summary;
  const messages = data?.messages.slice(0, most) ?? [];
  const search = params.size > 0 ? `?${params}` : '';
  const canCheck = summary?.can_receive ?? false;

  return (
    <AppShell>
      <SEO title="Inbox" description="Replies to your emails." noindex />
      <div className={cn('mb-5', openId && 'hidden lg:block')}>
        <PageHeader
          title="Inbox"
          description="Replies to your emails. New ones show up by themselves."
          primaryAction={canCheck && <Button variant="outline" disabled={checking} onClick={check}><RefreshCw className={cn(checking && 'motion-safe:animate-spin')} /> {checking ? 'Checking…' : 'Check now'}</Button>}
        />
      </div>

      {!data && !openId && (error
        ? <EmptyState icon={AlertTriangle} title="Couldn’t load your replies" description={error} action={<Button variant="outline" onClick={reload}>Try again</Button>} />
        : <SkeletonRows />)}

      {summary?.all === 0 && !openId && (
        canCheck
          ? <EmptyState icon={InboxIcon} title="No replies yet" description="We look for new ones every 5 minutes. When someone answers, their follow-ups stop by themselves." />
          : <EmptyState icon={InboxIcon} title="Connect Gmail to see replies" description="Peak Xender can read replies in Gmail mailboxes. For other mailboxes, look in your own email app." action={<Button asChild variant="outline"><Link to="/accounts">Open Sender Accounts</Link></Button>} />
      )}

      {(openId !== null || (summary && summary.all > 0)) && (
        <div className="lg:grid lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:items-start lg:gap-6 xl:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
          <section aria-label="Replies" data-keep-scroll="replies" className={cn('space-y-3 lg:sticky lg:top-20 lg:-m-1 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:p-1', openId && 'hidden lg:block')}>
            <div className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Name, address or subject" aria-label="Search replies" className="pl-9" />
            </div>
            {summary && (
              <FilterChips
                label="Which replies"
                value={show}
                onChange={(v) => filter({ show: String(v) })}
                chips={[
                  { value: 'all', label: 'All' },
                  { value: 'unread', label: 'Unread', count: summary.unread },
                  ...KINDS.filter((k) => summary.kinds[k.value] || show === k.value).map((k) => ({ value: k.value, label: k.chip, count: summary.kinds[k.value] ?? 0 })),
                ]}
              />
            )}
            {error && data && <p role="status" className="text-sm text-muted-foreground">Couldn’t refresh. <button type="button" onClick={reload} className="!min-h-0 font-medium text-foreground underline underline-offset-2">Try again</button></p>}
            {messages.length > 0 ? <ReplyList messages={messages} openId={openId} search={search} onOpen={() => { if (!openId) left.current = window.scrollY; }} />
              : data && <EmptyState title={q ? `Nothing found for “${q}”` : 'No replies here'} action={<Button variant="outline" onClick={() => { setTyped(''); filter({ show: 'all', q: '' }); }}>Show all</Button>} />}
            {data && data.messages.length > most && most < MOST && <Button variant="outline" className="w-full" onClick={() => setMost(Math.min(MOST, most + PAGE))}>Show more</Button>}
          </section>

          {openId ? <Message key={openId} id={openId} back={`/inbox${search}`} onChanged={reload} />
            : <div className="hidden min-h-[16rem] items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted-foreground lg:flex">Choose a reply to read it</div>}
        </div>
      )}
    </AppShell>
  );
}
