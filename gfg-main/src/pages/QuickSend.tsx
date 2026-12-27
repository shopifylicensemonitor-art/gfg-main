import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ChevronLeft } from 'lucide-react';
import { api, type Account, type ContactListInfo } from '@/api';
import { AppShell } from '@/components/AppShell';
import { SEO } from '@/components/SEO';
import { EmailEditor, type EmailSetting } from '@/components/campaigns/EmailEditor';
import { LivePreview } from '@/components/campaigns/LivePreview';
import { APP_MOST, newDraft, nobody, working, type QuickDraft } from '@/components/quicksend/draft';
import { How, type QuickReview } from '@/components/quicksend/How';
import { SaveTemplate } from '@/components/quicksend/SaveTemplate';
import { Who } from '@/components/quicksend/Who';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { MoreMenu } from '@/components/ui/list-row';
import { Skeleton, SkeletonRows } from '@/components/ui/skeleton';
import { Stepper, type StepDef } from '@/components/ui/stepper';
import { ToastAction } from '@/components/ui/toast';
import { showError, toast } from '@/hooks/use-toast';
import { useFullPage } from '@/hooks/useFullPage';
import { useGoals } from '@/hooks/useGoals';
import { useOpened } from '@/hooks/useOpened';
import { useQuickDraft } from '@/hooks/useQuickDraft';
import { stopChime } from '@/lib/chime';
import { asPlain, hasText } from '@/lib/emailHtml';
import { count, errorText } from '@/lib/format';
import { LONG_LINK, mailLink } from '@/lib/mailLink';
import { moveOldTemplates } from '@/lib/oldTemplates';
import { openMail, whenLeft } from '@/lib/openMail';
import { personalise } from '@/lib/personalise';
import type { Person } from '@/lib/quickPeople';
import { deviceZone } from '@/lib/schedule';
import { useKept } from '@/lib/keepPlace';

type StepId = 'who' | 'message' | 'send';
const STEPS: (StepDef & { id: StepId })[] = [
  { id: 'who', title: 'Who gets it', hint: 'Paste, upload or pick a list' },
  { id: 'message', title: 'Message', hint: 'Subject and text' },
  { id: 'send', title: 'How to send', hint: 'Here, or in your email app' },
];
/** What a group reads where one person would read their own details. */
const EVERYONE = { first_name: 'there', store_name: 'your store' };

interface Around { accounts: Account[]; lists: ContactListInfo[]; zone: string }

function Composer({ around, setLists }: { around: Around; setLists: (lists: ContactListInfo[]) => void }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { draft, change, save, state } = useQuickDraft();
  if (!draft) return <div className="space-y-5" role="status" aria-label="Loading"><Skeleton className="h-14 w-2/3" /><SkeletonRows /></div>;
  const wanted = STEPS.findIndex((s) => s.id === params.get('step'));
  // Without anyone to send to, it starts with who.
  const current = working(draft).length > 0 ? Math.max(0, wanted) : 0;
  const goTo = (step: StepId) => { save(); navigate(step === 'who' ? '/send' : `/send?step=${step}`); };
  return <Steps {...{ around, setLists, draft, change, save, state, current, goTo }} />;
}

interface StepsProps extends Omit<ReturnType<typeof useQuickDraft>, 'draft'> {
  around: Around;
  setLists: (lists: ContactListInfo[]) => void;
  draft: QuickDraft;
  current: number;
  goTo: (step: StepId) => void;
}

function Steps({ around: { accounts, lists, zone }, setLists, draft, change, state, current, goTo }: StepsProps) {
  const navigate = useNavigate();
  const goals = useGoals();
  const { isOpened, mark, unmark, today } = useOpened(draft.name, goals);
  const [review, setReview] = useState<QuickReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [busy, setBusy] = useState(false);
  const [auto, setAuto] = useKept('open-next', false);
  const [includeOpened, setIncludeOpened] = useKept('include-opened', false);
  const step = STEPS[current].id;
  const { people, subject, body_html, way, sender_ids, hours, start_time, end_time, mail } = draft;
  const app = way === 'app';

  const all = useMemo(() => people.filter((p) => p.ok), [people]);
  const openedBefore = useMemo(() => all.filter((p) => isOpened(p.email)).length, [all, isOpened]);
  const mailboxes = accounts.filter((a) => a.status === 'active' && (!sender_ids || sender_ids.includes(a.id)));

  // Only for sending from here: who was already emailed another way stays out, unless you say so.
  const without = app && !includeOpened && openedBefore > 0;
  const wantedPeople = useMemo(() => (without ? all.filter((p) => !isOpened(p.email)) : all), [without, all, isOpened]);
  const request = useMemo(() => ({
    subject, body_html, recipients: wantedPeople.map(({ email, fields }) => ({ ...fields, email })),
    ...(app && { sender_ids, ...(hours && { start_time, end_time }) }), time_zone: zone,
  }), [subject, body_html, wantedPeople, app, sender_ids, hours, start_time, end_time, zone]);

  useEffect(() => {
    if (step !== 'send') return;
    let here = true;
    setReview(null);
    setError(null);
    if (request.recipients.length === 0) return;
    const timer = setTimeout(() => {
      api.reviewQuickSend(request).then((r) => { if (here) setReview(r); }, (e) => { if (here) setError(errorText(e)); });
    }, 250);
    return () => { here = false; clearTimeout(timer); };
  }, [step, request, tries]);

  const ready = useMemo(() => {
    if (!review) return [];
    const can = new Set(review.emails.map((e) => e.toLowerCase()));
    return wantedPeople.filter((p) => can.has(p.email.toLowerCase()));
  }, [review, wantedPeople]);

  const problem = (() => {
    if (wantedPeople.length === 0) return { message: openedBefore > 0 ? 'You already opened every email on this list in your email app.' : 'Add who gets it first.', step: openedBefore > 0 ? undefined : 'who' as const };
    if (!subject.trim() && !hasText(body_html)) return { message: 'Write a subject or a message.', step: 'message' as const };
    if (review && ready.length === 0) return { message: 'Nobody on this list can be emailed: they unsubscribed or their address doesn’t work.', step: 'who' as const };
    if (app && wantedPeople.length > APP_MOST) return { message: `Quick Send sends to ${APP_MOST.toLocaleString()} people at most. Use a campaign, or a shorter list.`, step: 'who' as const };
    const other = app && review?.problems[0];
    return other ? { message: other.message } : null;
  })();

  // ── In your email app ────────────────────────────────────────────────────
  const goalReached = Boolean(goals.goal && today >= goals.goal);
  const waiting = ready.filter((p) => !isOpened(p.email));
  const size = mail.grouped ? mail.size : 1;
  const next = waiting.slice(0, Math.min(size, goals.goal ? Math.max(0, goals.goal - today) : size));

  const linkFor = (to: Person[]) => {
    const [email, fields] = mail.grouped ? ['', EVERYONE] : [to[0].email, to[0].fields];
    const read = (words: string) => personalise(words, email, fields, mail.brand);
    // In a group nobody is in To, unless it's you.
    const people = to.map((p) => p.email);
    return mailLink({
      ...(mail.grouped && !mail.myInbox.trim() ? { to: [], bcc: [...people, mail.bcc].join(',') } : { to: people, bcc: mail.bcc }),
      subject: read(subject), text: read(asPlain(body_html)).trim(), cc: mail.cc, hideCc: mail.hideCc, myInbox: mail.myInbox,
    });
  };

  const stopWatching = useRef<() => void>();
  useEffect(() => () => { stopWatching.current?.(); stopChime(); }, []);
  /** Opened, and the screen went to the mail app: the next one can follow when it's back. */
  const [away, setAway] = useState(false);

  const open = (to: Person[], byItself = false) => {
    if (to.length === 0) return;
    stopWatching.current?.();
    mark(to);
    openMail(linkFor(to));
    stopWatching.current = whenLeft((left) => {
      setAway(left);
      if (left) return;
      setAuto(false);
      if (byItself) {
        // Some browsers only open the mail app after a tap.
        unmark(to);
        toast({ title: 'The next one didn’t open by itself', description: 'Your browser wants a tap for each one. Use the button.' });
        return;
      }
      toast({
        title: 'Did your email app open?',
        description: 'If not, choose one as this device’s default for email.',
        duration: 12_000,
        action: <ToastAction altText="It didn’t open" onClick={() => unmark(to)}>It didn’t</ToastAction>,
      });
    });
  };
  const openNext = useRef(() => {});
  useEffect(() => { openNext.current = () => open(next, true); });

  useEffect(() => {
    if (!auto || !away || step !== 'send' || app) return;
    let timer: ReturnType<typeof setTimeout>;
    const back = () => {
      if (document.visibilityState !== 'visible') return;
      clearTimeout(timer);
      timer = setTimeout(() => { setAway(false); openNext.current(); }, 800);
    };
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => { clearTimeout(timer); window.removeEventListener('focus', back); document.removeEventListener('visibilitychange', back); };
  }, [auto, away, step, app]);

  // ── From your mailboxes ──────────────────────────────────────────────────
  const send = async () => {
    setBusy(true);
    try {
      const result = await api.quickSend(request);
      // It's on its way: another tap must not send it again.
      change({ ...nobody, subject: '', body_html: '' });
      toast(result.processing_started === false
        ? { title: 'Waiting to go out', description: `The first try didn’t work: ${result.processing_error}. It’s tried again by itself.` }
        : { title: 'On its way', description: result.message });
      navigate(`/campaigns/${result.campaign_id}`, { replace: true });
    } catch (e) {
      showError(e);
      setBusy(false);
      setTries((n) => n + 1);
    }
  };

  const leaveOut = (field: string) => {
    const has = (p: Person) => personalise(`{{${field}}}`, '', p.fields) !== '';
    const kept = people.filter((p) => !p.ok || has(p));
    const before = people;
    change({ people: kept });
    toast({ title: `${count(people.length - kept.length, 'person', 'people')} left out`, duration: 10_000, action: <ToastAction altText="Undo" onClick={() => change({ people: before })}>Undo</ToastAction> });
  };

  const startOver = () => {
    const before = draft;
    change({ ...newDraft(), mail, way });
    goTo('who');
    toast({ title: 'Cleared', duration: 10_000, action: <ToastAction altText="Undo" onClick={() => change(before)}>Undo</ToastAction> });
  };

  const setting: EmailSetting = {
    campaignId: null,
    people: all.slice(0, 5),
    mailboxes: mailboxes.length > 0 ? mailboxes : accounts.filter((a) => a.status === 'active'),
    sendTest: (email) => api.sendQuickTest({ ...email, fields: all[0]?.fields }),
  };
  // In your email app it comes from you, and a group reads one text.
  const preview = {
    subject, html: body_html,
    people: !app && mail.grouped ? [{ email: `a group of ${mail.size}`, fields: EVERYONE }] : setting.people,
    sender: app ? setting.mailboxes[0] : { email: '', display_name: mail.brand },
  };
  const finishLabel = !review && !problem && !error ? 'Checking…' : app
    ? (ready.length > 0 ? `Send to ${count(ready.length, 'person', 'people')}` : 'Send')
    : ready.length > 0 && waiting.length === 0 ? 'All sent'
      : goalReached ? 'Goal reached for today'
        : mail.grouped ? `Open the next ${next.length > 1 ? next.length : ''}`.trim() : ready.length === waiting.length ? 'Open the first one' : 'Open the next one';
  const empty = people.length === 0 && !subject && !hasText(body_html);
  const long = !app && step === 'send' && next.length > 0 && linkFor(next).length > LONG_LINK;

  return (
    <>
      <header className="mb-3 md:mb-5">
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-1 md:grid-cols-[minmax(0,1fr)_auto]">
          <Link to="/dashboard" aria-label="Back to Home" className="-ml-3 flex h-11 w-11 items-center justify-center text-muted-foreground hover:text-foreground md:hidden"><ChevronLeft className="h-5 w-5" aria-hidden="true" /></Link>
          {/* Phones already show the name in the bar above. */}
          <h1 className="truncate font-semibold tracking-tight text-foreground max-md:sr-only md:!text-2xl">Quick Send</h1>
          <p className="col-start-2 min-h-5 text-xs text-muted-foreground md:col-start-1 md:row-start-2">
            <span role="status">{state === 'failed' ? 'Not saved. Check your connection.' : state === 'saving' ? 'Saving…' : empty ? 'One email to a few people, right now' : 'Saved'}</span>
            {goals.goal && <Link to="/settings/sending" className="ml-2 underline-offset-2 hover:underline">Today: {today.toLocaleString()} of {goals.goal.toLocaleString()}</Link>}
          </p>
          <div className="col-start-3 row-start-1 md:col-start-2 md:row-span-2">
            {!empty && <MoreMenu label="More" className="h-11 w-11" actions={[{ label: 'Start over', onSelect: startOver }]} />}
          </div>
        </div>
      </header>

      <Stepper
        steps={STEPS}
        current={current}
        reachable={all.length > 0 ? STEPS.length - 1 : 0}
        onStepChange={(i) => goTo(STEPS[i].id)}
        validate={() => (step === 'who' && all.length === 0 ? (people.length > 0 ? 'None of these addresses work.' : 'Add at least one email address.') : null)}
        aside={step === 'who' ? undefined : <LivePreview {...preview} />}
        busy={busy}
        finishLabel={finishLabel}
        finishDisabled={Boolean(problem) || !review || (!app && next.length === 0)}
        onFinish={app ? send : () => open(next)}
      >
        {step === 'who' && <Who draft={draft} onChange={change} lists={lists} onListsChange={async () => { const now = await api.getContactLists(); setLists(now); return now; }} />}
        {step === 'message' && (
          <div className="space-y-3">
            <EmailEditor id="quick" title="Your message" value={draft} onChange={(next) => change(next)} shownSubject={subject} setting={setting} />
            <SaveTemplate subject={subject} html={body_html} />
          </div>
        )}
        {step === 'send' && (
          <>
            <How
              {...{ draft, accounts, zone, review, error, problem, ready, openedBefore, includeOpened, isOpened, auto, goalReached }}
              onChange={change}
              onReload={() => setTries((n) => n + 1)}
              onStep={goTo}
              onLeaveOut={leaveOut}
              onIncludeOpened={setIncludeOpened}
              onOpen={(person) => open([person])}
              onUnmark={unmark}
              onAuto={setAuto}
            />
            {long && <p className="mt-4 text-xs text-muted-foreground">This is a long email. Some email apps cut it off, so check the end before you send.</p>}
          </>
        )}
      </Stepper>
    </>
  );
}

/** One email to a few people, now: who, what, and how. */
export default function QuickSend() {
  const [around, setAround] = useState<Around | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      const [accounts, lists, settings] = await Promise.all([api.getAccounts(), api.getContactLists(), api.getSettings()]);
      setAround({ accounts, lists, zone: settings.TIME_ZONE || deviceZone() });
    } catch (e) {
      setError(errorText(e));
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    moveOldTemplates().then((moved) => { if (moved > 0) toast({ title: `${count(moved, 'template')} moved to your account`, description: 'You find them under Templates.' }); });
  }, []);
  useFullPage(!error);

  return (
    <AppShell>
      <SEO title="Quick Send" description="Send one email to a few people now." noindex />
      {error ? <EmptyState icon={AlertTriangle} title="Couldn’t open Quick Send" description={error} action={<Button variant="outline" onClick={load}>Try again</Button>} />
        : !around ? <div className="space-y-5" role="status" aria-label="Loading"><Skeleton className="h-14 w-2/3" /><SkeletonRows /></div>
          : <Composer around={around} setLists={(lists) => setAround((now) => now && { ...now, lists })} />}
    </AppShell>
  );
}
