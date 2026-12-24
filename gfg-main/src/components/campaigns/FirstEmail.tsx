import { Plus } from 'lucide-react';
import { emptyEmail, MAX_VERSIONS, versionName, type CampaignDraft } from '@/components/campaigns/draft';
import { EmailEditor, type EmailSetting } from '@/components/campaigns/EmailEditor';
import { Button } from '@/components/ui/button';
import { FilterChips } from '@/components/ui/filter-chips';
import { ToastAction } from '@/components/ui/toast';
import { toast } from '@/hooks/use-toast';
import type { ChangeDraft } from '@/hooks/useCampaignDraft';

interface FirstEmailProps {
  draft: CampaignDraft;
  onChange: ChangeDraft;
  /** Which version is open. */
  version: number;
  onVersion: (version: number) => void;
  setting: EmailSetting;
}

/** The first email, and other versions of it that take turns. */
export function FirstEmail({ draft, onChange, version, onVersion, setting }: FirstEmailProps) {
  const { versions } = draft;
  const several = versions.length > 1;
  const letter = versionName(version);

  const add = () => {
    // Starts from what's written: you change what you want to compare.
    onChange({ versions: [...versions, { ...(versions[version] ?? emptyEmail()) }] });
    onVersion(versions.length);
  };
  const remove = () => {
    const gone = versions[version];
    onChange({ versions: versions.filter((_, i) => i !== version) });
    onVersion(Math.max(0, version - 1));
    toast({
      title: `Version ${letter} removed`,
      duration: 10_000,
      action: <ToastAction altText="Undo" onClick={() => onChange((d) => ({ versions: [...d.versions.slice(0, version), gone, ...d.versions.slice(version)] }))}>Undo</ToastAction>,
    });
  };

  return (
    <div className="space-y-5">
      {several && (
        <div className="space-y-2">
          <FilterChips label="Which version" value={String(version)} onChange={(v) => onVersion(Number(v))} chips={versions.map((_, i) => ({ value: String(i), label: `Version ${versionName(i)}` }))} />
          <p className="text-xs text-muted-foreground">Each person gets one version, in turn.</p>
        </div>
      )}
      <EmailEditor
        key={`${versions.length}-${version}`}
        id="first-email"
        title={several ? `First email, version ${letter}` : 'First email'}
        value={versions[version]}
        onChange={(change) => onChange((d) => ({ versions: d.versions.map((v, i) => (i === version ? { ...v, ...change } : v)) }))}
        shownSubject={versions[version].subject.trim() || versions[0].subject}
        subjectHint={version > 0 && !versions[version].subject.trim() ? 'Left empty, it uses the subject of version A.' : undefined}
        setting={setting}
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border pt-4">
        {versions.length < MAX_VERSIONS && <Button type="button" variant="ghost" size="sm" className="-ml-3" onClick={add}><Plus /> Add another version</Button>}
        {several && <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={remove}>Remove version {letter}</Button>}
        {!several && <p className="text-xs text-muted-foreground">Versions take turns, so not everyone gets the same text.</p>}
      </div>
    </div>
  );
}
