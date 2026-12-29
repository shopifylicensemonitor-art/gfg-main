import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Mail } from 'lucide-react';
import { api, type CampaignPreview } from '@/api';
import { emailName, versionName } from '@/components/campaigns/draft';
import { EmailPreview } from '@/components/campaigns/EmailPreview';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterChips } from '@/components/ui/filter-chips';
import { Skeleton } from '@/components/ui/skeleton';
import { hasText } from '@/lib/emailHtml';
import { errorText } from '@/lib/format';
import { useKept } from '@/lib/keepPlace';

/** Each email of a campaign, as a few of its people get it. */
export function Emails({ campaignId, steps }: { campaignId: number; steps: number[] }) {
  const [step, setStep] = useKept('email', 1);
  const [index, setIndex] = useState(0);
  const [previews, setPreviews] = useState<CampaignPreview[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setPreviews(null);
    setIndex(0);
    setError(null);
    try {
      setPreviews(await api.previewCampaign(campaignId, step, 5));
    } catch (e) {
      setError(errorText(e));
    }
  }, [campaignId, step]);
  useEffect(() => { load(); }, [load]);

  const shown = previews?.[index];
  const turn = (by: number) => setIndex((index + by + previews!.length) % previews!.length);

  return (
    <div className="max-w-2xl space-y-4">
      {steps.length > 1 && (
        <FilterChips label="Which email" value={String(step)} onChange={(v) => setStep(Number(v))} chips={steps.map((n) => ({ value: String(n), label: emailName(n) }))} />
      )}
      {error && <EmptyState title="Couldn’t load this email" description={error} action={<Button variant="outline" onClick={load}>Try again</Button>} />}
      {!previews && !error && <Skeleton className="h-64 w-full rounded-xl" />}
      {shown && !hasText(shown.body_html) && !shown.subject && <EmptyState icon={Mail} title="This email is still empty" />}
      {shown && (hasText(shown.body_html) || shown.subject) && (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {shown.made_up ? 'With made-up people, because no contacts are chosen yet.' : `As person ${index + 1} of ${previews!.length} sees it`}
            </p>
            {previews!.length > 1 && (
              <div className="flex shrink-0 gap-1">
                <Button size="icon" variant="outline" aria-label="Previous person" onClick={() => turn(-1)}><ChevronLeft /></Button>
                <Button size="icon" variant="outline" aria-label="Next person" onClick={() => turn(1)}><ChevronRight /></Button>
              </div>
            )}
          </div>
          <EmailPreview
            subject={shown.subject}
            html={shown.body_html}
            to={shown.recipient_email}
            from={shown.sender_email}
            note={shown.version ? `Version ${versionName(shown.version - 1)}` : undefined}
          />
        </>
      )}
    </div>
  );
}
