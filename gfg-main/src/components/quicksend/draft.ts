import { once, readPeople, type Columns, type Person } from '@/lib/quickPeople';
import { asHtml } from '@/lib/emailHtml';

export type Source = 'paste' | 'file' | 'list';

/** What "Open in my email app" needs to know. */
export interface MailOptions {
  /** Fills {{brand}}. */
  brand: string;
  cc: string;
  hideCc: boolean;
  bcc: string;
  myInbox: string;
  grouped: boolean;
  size: number;
}

export interface QuickDraft {
  source: Source;
  /** What's in the box while pasting. */
  text: string;
  /** The file or list the people came from. */
  name: string;
  people: Person[];
  duplicates: number;
  subject: string;
  body_html: string;
  way: 'app' | 'mail';
  sender_ids: number[] | null;
  /** Only between these hours, instead of right away. */
  hours: boolean;
  start_time: string;
  end_time: string;
  mail: MailOptions;
}

/** The most people one Quick Send holds; the server sends to at most APP_MOST of them. */
export const MOST = 10_000;
export const APP_MOST = 5000;

export const newDraft = (): QuickDraft => ({
  source: 'paste', text: '', name: '', people: [], duplicates: 0, subject: '', body_html: '',
  way: 'app', sender_ids: null, hours: false, start_time: '08:00', end_time: '18:00',
  mail: { brand: '', cc: '', hideCc: true, bcc: '', myInbox: '', grouped: false, size: 20 },
});

export const nobody = { text: '', name: '', people: [] as Person[], duplicates: 0 };

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** What was saved, also by the page Quick Send used to be. */
export function draftFromSaved(saved: unknown): QuickDraft {
  const fresh = newDraft();
  if (!saved || typeof saved !== 'object') return fresh;
  const s = saved as Record<string, unknown>;
  if (s.version === 2) {
    const kept = s.draft as Partial<QuickDraft>;
    return { ...fresh, ...kept, ...once(kept.people ?? []), duplicates: kept.duplicates ?? 0, mail: { ...fresh.mail, ...kept.mail } };
  }
  const { people, duplicates } = readPeople(text(s.emailText), (s.csvMappings ?? {}) as Columns);
  const name = text(s.uploadedFileName);
  return {
    ...fresh,
    ...(name ? { source: 'file', name } : { text: text(s.emailText) }),
    people: people.slice(0, MOST), duplicates,
    subject: text(s.subject), body_html: asHtml(text(s.body)),
    mail: {
      ...fresh.mail, brand: text(s.userName), cc: text(s.cc), bcc: text(s.bcc), myInbox: text(s.myInboxTo), hideCc: s.ccRoutingMode !== 'normal',
      size: Number(s.bccBatchSize) > 0 ? Number(s.bccBatchSize) : fresh.mail.size,
    },
  };
}

export const savedDraft = (draft: QuickDraft) => ({ version: 2, draft });
export const working = (draft: QuickDraft) => draft.people.filter((p) => p.ok);
