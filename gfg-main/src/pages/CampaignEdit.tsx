import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ChevronLeft, Pause } from 'lucide-react';
import { api, type Account, type CampaignReview, type CampaignStatus, type ContactListInfo, type SamplePerson } from '@/api';
import { AppShell } from '@/components/AppShell';
import { SEO } from '@/components/SEO';
import { Basics } from '@/components/campaigns/Basics';
import { changesOf, draftFrom, newDraft, subjectOf, upToDate, versionName, type CampaignDraft } from '@/components/campaigns/draft';
import type { EmailSetting } from '@/components/campaigns/EmailEditor';
import { FirstEmail } from '@/components/campaigns/FirstEmail';
import { FollowUps } from '@/components/campaigns/FollowUps';
import { LivePreview } from '@/components/campaigns/LivePreview';
import { Review, type StepId } from '@/components/campaigns/Review';
import { Schedule } from '@/components/campaigns/Schedule';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton, SkeletonRows } from '@/components/ui/skeleton';
import { Stepper, type StepDef } from '@/components/ui/stepper';
import { ToastAction } from '@/components/ui/toast';
import { showError, toast } from '@/hooks/use-toast';
import { useAction } from '@/hooks/useAction';
import { useCampaignDraft } from '@/hooks/useCampaignDraft';
import { count, errorText } from '@/lib/format';
import { deviceZone } from '@/lib/schedule';

const STEPS: (StepDef & { id: StepId })[] = [
  { id: 'basics', title: 'Name and people', hint: 'Who gets it, and from where' },
  { id: 'email', title: 'First email', hint: 'Subject and message' },
  { id: 'followups', title: 'Follow-ups', hint: 'Optional' },
  { id: 'schedule', title: 'Schedule', hint: 'Days and hours' },
  { id: 'review', title: 'Review', hint: 'Check it and launch' },
];

const addressOf = (id: number, step: StepId) => `/campaigns/${id}/edit${step === 'basics' ? '' : `?step=${step}`}`;

/** Changes that were left unsaved. They wait in this tab until you come back to the campaign. */
const leftover = {
  key: (id: number) => `peak:campaign-edits:${id}`,
  keep(id: number, draft: CampaignDraft, stored: CampaignDraft) {
    sessionStorage.setItem(leftover.key(id), JSON.stringify({ draft, basedOn: JSON.stringify(changesOf(stored)) }));
  },
  /** Only if the campaign is still what it was when they were made. */
  take(id: number, stored: CampaignDraft): CampaignDraft | null {
    const text = sessionStorage.getItem(leftover.key(id));
    sessionStorage.removeItem(leftover.key(id));
    if (!text) return null;
    const { draft, basedOn } = JSON.parse(text);
    return basedOn === JSON.stringify(changesOf(stored)) ? draft : null;
  },
};

interface Start {
  id: number | null;
  status: CampaignStatus;
  /** What the server has. */
  stored: CampaignDraft;
  draft: CampaignDraft;
  /** The draft has changes from an earlier visit that were never saved. */
  leftUnsaved: boolean;
  people: number;
  samples: SamplePerson[];
  accounts: Account[];
  lists: ContactListInfo[];
}

async function loadStart(id: number | null): Promise<Start> {
  const [form, accounts, lists, settings] = await Promise.all([
    id ? api.getCampaignForm(id) : null, api.getAccounts(), api.getContactLists(), api.getSettings(),
  ]);
  const zone = settings.TIME_ZONE || deviceZone();
  if (!form) {
    const stored = newDraft(zone);
    const draft = lists.length === 1 ? { ...stored, contact_list: lists[0].list_name } : stored;
    return { id, status: 'draft', stored, draft, leftUnsaved: false, people: 0, samples: [], accounts, lists };
  }
  const stored = draftFrom(form);
  const left = form.editable ? leftover.take(form.id, stored) : null;
  const draft = left ?? upToDate(stored, { mailboxes: accounts.map((a) => a.id), time_zone: form.status === 'draft' ? zone : undefined });
  return { id, status: form.status, stored, draft, leftUnsaved: left !== null, people: form.people, samples: form.samples, accounts, lists };
}

/** A few people of the chosen list, to preview with. */
function useSamples(list: string, start: Start): SamplePerson[] {
  const [samples, setSamples] = useState(start.samples);
  const last = useRef(start.stored.contact_list);
  useEffect(() => {
    if (list === last.current) return;
    last.current = list;
    if (!list || list === start.stored.contact_list) {
      setSamples(list ? start.samples : []);
      return;
    }
    api.getContacts(list, 5)
      .then((rows) => { if (last.current === list) setSamples(rows.map(({ email, fields }) => ({ email, fields }))); })
      .catch(() => { /* the preview uses made-up people */ });
  }, [list, start]);
  return samples;
}

function Composer({ start, composer }: { start: Start; composer: string }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const launched = start.status === 'paused';
  const steps = launched ? STEPS.slice(0, -1) : STEPS;

  const [lists, setLists] = useState(start.lists);
  const [version, setVersion] = useState(0);
  const [openFollowUp, setOpenFollowUp] = useState<string | null>(null);
  const [nameMissing, setNameMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<CampaignReview | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  const { draft, change, save, discard, id, saving, dirty, failure } = useCampaignDraft({
    id: start.id,
    start: start.draft,
    stored: start.stored,
    autosave: !launched,
    // It has an address of its own now, so a reload or Back finds it again.
    onCreated: (created) => navigate(addressOf(created, 'basics'), { replace: true, state: { composer } }),
    onLeave: ({ draft: left, saving: finishing, isNew }) => {
      const keep = () => {
        if (!start.id) return;
        leftover.keep(start.id, left, start.stored);
        const goBack = () => navigate(addressOf(start.id!, step));
        toast({ title: 'Your changes aren’t saved yet', description: 'They wait here until you close the app.', duration: 10_000, action: <ToastAction altText="Go back" onClick={goBack}>Go back</ToastAction> });
      };
      if (!finishing) return keep();
      finishing.then(() => { if (isNew) toast({ title: 'Draft saved', description: left.name.trim() }); }, (e) => { showError(e); keep(); });
    },
  });
  const samples = useSamples(draft.contact_list, start);

  const mailboxes = start.accounts.filter((a) => a.status === 'active' && (!draft.sender_ids || draft.sender_ids.includes(a.id)));
  const setting: EmailSetting = { campaignId: id, people: samples, mailboxes };
  const wanted = steps.findIndex((s) => s.id === params.get('step'));
  // A new campaign starts with its name.
  const current = id ? Math.max(0, wanted) : 0;
  const step = steps[current].id;
  const shownVersion = Math.min(version, draft.versions.length - 1);

  const loadReview = useCallback(async () => {
    setReviewError(null);
    try {
      const saved = await save();
      setReview(saved ? await api.getCampaignReview(saved) : null);
    } catch (e) {
      setReviewError(errorText(e));
    }
  }, [save]);
  useEffect(() => {
    if (step !== 'review') return;
    setReview(null);
    loadReview();
  }, [step, loadReview]);

  const needName = () => {
    if (draft.name.trim()) return false;
    setNameMissing(true);
    nameRef.current?.focus();
    return true;
  };

  const goTo = async (next: StepId) => {
    let known = id;
    if (!launched) {
      const saved = save();
      if (known) saved.catch(() => { /* the line under the name says so */ });
      else {
        // Its first save, which also gives it its address.
        setBusy(true);
        try { known = await saved; } catch (e) { showError(e); } finally { setBusy(false); }
      }
    }
    if (known) navigate(addressOf(known, next), { state: { composer } });
  };

  /** Save draft, or Save changes for one that's paused. */
  const finish = async () => {
    if (!id && needName()) return;
    setBusy(true);
    try {
      const saved = await save();
      toast({ title: launched ? 'Changes saved' : 'Draft saved' });
      navigate(launched ? `/campaigns/${saved}` : '/campaigns');
    } catch (e) {
      showError(e);
      setBusy(false);
    }
  };

  const launch = async () => {
    setBusy(true);
    try {
      const saved = await save();
      const { message } = await api.launchCampaign(saved!);
      toast({ title: `${draft.name.trim()} launched`, description: message });
      navigate(`/campaigns/${saved}`, { replace: true });
    } catch (e) {
      showError(e);
      setBusy(false);
      loadReview();
    }
  };

  const followUp = draft.followUps.findIndex((f) => f.key === openFollowUp);
  const previewed = step === 'followups' && followUp >= 0
    ? { subject: subjectOf(draft, followUp), html: draft.followUps[followUp].body_html, note: `Follow-up ${followUp + 1}` }
    : { subject: subjectOf(draft, -1, shownVersion), html: draft.versions[shownVersion].body_html, note: draft.versions.length > 1 ? `Version ${versionName(shownVersion)}` : undefined };

  const savedText = failure ? '' : launched ? (dirty ? 'Unsaved changes' : 'No changes yet') : saving || (id && dirty) ? 'Saving…' : id ? 'Saved' : 'Not saved yet';
  const saveLabel = launched ? 'Save changes' : 'Save draft';

  return (
    <>
      <SEO title={draft.name.trim() || 'New campaign'} description="Write a campaign and its follow-ups." noindex />
      <header className="mb-3 md:mb-5">
        {/* Phones: back, name and save on one line, so the form starts higher. */}
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-1 md:grid-cols-[minmax(0,1fr)_auto_auto] md:gap-x-3">
          <Link to={launched ? `/campaigns/${id}` : '/campaigns'} className="row-span-2 -ml-3 flex items-center justify-center text-sm text-muted-foreground hover:text-foreground md:row-span-1 md:-ml-1 md:justify-start md:gap-0.5">
            <ChevronLeft className="h-5 w-5 md:h-4 md:w-4" aria-hidden="true" /> <span className="sr-only md:not-sr-only">{launched ? 'Back' : 'Campaigns'}</span>
          </Link>
          <h1 className="col-start-2 row-start-1 truncate !text-lg font-semibold leading-6 tracking-tight text-foreground md:col-span-3 md:col-start-1 md:row-start-2 md:!text-2xl">{draft.name.trim() || 'New campaign'}</h1>
          <p role="status" className="col-start-2 row-start-2 min-h-5 text-xs text-muted-foreground md:row-start-1 md:min-h-0">{savedText}</p>
          <Button size="sm" variant="outline" className="col-start-3 row-span-2 row-start-1 ml-2 md:row-span-1 md:ml-0" disabled={busy || (launched && !dirty)} onClick={finish}>{saveLabel}</Button>
        </div>
        {failure && <p role="alert" className="mt-1 text-sm text-destructive">Not saved: {failure}</p>}
        {start.leftUnsaved && launched && dirty && (
          <div role="status" className="mt-3 flex items-center gap-3 rounded-xl border border-warning/30 bg-warning/10 px-4 py-2.5">
            <p className="min-w-0 flex-1 text-sm text-foreground">These are your changes from before. They aren’t saved yet.</p>
            <Button size="sm" variant="outline" onClick={discard}>Discard</Button>
          </div>
        )}
      </header>

      <Stepper
        steps={steps}
        current={current}
        reachable={id ? steps.length - 1 : 0}
        onStepChange={(i) => goTo(steps[i].id)}
        validate={() => (step === 'basics' && needName() ? false : null)}
        aside={step === 'email' || step === 'followups' ? <LivePreview {...previewed} people={samples} sender={mailboxes[0]} /> : undefined}
        busy={busy}
        finishLabel={launched ? saveLabel : review && review.people > 0 ? `Launch to ${count(review.people, 'person', 'people')}` : 'Launch'}
        finishDisabled={launched ? !dirty : !review || review.problems.length > 0}
        onFinish={launched ? finish : launch}
      >
        {step === 'basics' && (
          <Basics
            draft={draft}
            onChange={(next) => { change(next); setNameMissing(false); }}
            lists={lists}
            accounts={start.accounts}
            imported={lists.some((l) => l.list_name === start.stored.contact_list) || draft.contact_list !== start.stored.contact_list ? 0 : start.people}
            launched={launched}
            nameRef={nameRef}
            nameMissing={nameMissing}
            onChecked={async () => setLists(await api.getContactLists())}
          />
        )}
        {step === 'email' && <FirstEmail draft={draft} onChange={change} version={shownVersion} onVersion={setVersion} setting={setting} />}
        {step === 'followups' && <FollowUps draft={draft} onChange={change} open={openFollowUp} onOpen={setOpenFollowUp} launched={launched} setting={setting} />}
        {step === 'schedule' && <Schedule draft={draft} onChange={change} mailboxes={mailboxes} launched={launched} />}
        {step === 'review' && <Review draft={draft} setting={setting} review={review} error={reviewError} onReload={loadReview} onEdit={goTo} />}
      </Stepper>
    </>
  );
}

/** Phones: the composer's own buttons take the place of the bottom tabs. */
function useFullPage(on: boolean) {
  useEffect(() => {
    if (!on) return;
    document.body.dataset.fullPage = 'true';
    return () => { delete document.body.dataset.fullPage; };
  }, [on]);
}

/** Gets everything the composer starts from. A campaign that's sending or finished can't be edited as it is. */
function Opening({ id: address, composer }: { id: number | null; composer: string }) {
  const navigate = useNavigate();
  // A new campaign gets an address while it's being written; what's on the screen stays.
  const [id] = useState(address);
  const [start, setStart] = useState<Start | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setStart(await loadStart(id));
    } catch (e) {
      setError(errorText(e));
    }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  const { busy, run } = useAction(load);

  const closed = start?.status === 'sending' || start?.status === 'completed';
  useFullPage(!error && !closed);

  if (error) {
    return <EmptyState icon={AlertTriangle} title="Couldn’t open this campaign" description={error} action={<div className="flex gap-2"><Button variant="outline" onClick={load}>Try again</Button><Button asChild variant="outline"><Link to="/campaigns">See all campaigns</Link></Button></div>} />;
  }
  if (!start) return <div className="space-y-5"><Skeleton className="h-14 w-2/3" /><SkeletonRows /></div>;
  const goBack = <Button asChild variant="outline"><Link to={`/campaigns/${id}`}>Back to the campaign</Link></Button>;
  if (start.status === 'sending') {
    const pause = () => run('pause', async () => { await api.pauseCampaign(id!); return `${start.stored.name} paused`; });
    return <EmptyState icon={Pause} title={`${start.stored.name} is sending`} description="Pause it to change its emails or schedule. Emails that already went out stay as they are." action={<div className="flex flex-wrap justify-center gap-2"><Button disabled={busy !== null} onClick={pause}>Pause and edit</Button>{goBack}</div>} />;
  }
  if (start.status === 'completed') {
    const duplicate = () => run('duplicate', async () => {
      const copy = await api.duplicateCampaign(id!);
      navigate(addressOf(copy.id, 'basics'), { replace: true });
      return `Copied as “${copy.name}”`;
    });
    return <EmptyState icon={CheckCircle2} title={`${start.stored.name} has finished`} description="Duplicate it to change it and send it again." action={<div className="flex flex-wrap justify-center gap-2"><Button disabled={busy !== null} onClick={duplicate}>Duplicate</Button>{goBack}</div>} />;
  }
  return <Composer start={start} composer={composer} />;
}

/** Write a campaign: new, a draft, or one that's paused. */
export default function CampaignEdit() {
  const { id } = useParams();
  const { key, state } = useLocation();
  // Going from step to step, and getting its address, keep the page. Opening another campaign starts afresh.
  const composer: string = state?.composer ?? key;

  return (
    <AppShell>
      <Opening key={composer} id={id ? Number(id) : null} composer={composer} />
    </AppShell>
  );
}
