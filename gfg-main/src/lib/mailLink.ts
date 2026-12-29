/** mailLink.ts — opens a written email in the mail app of this device, ready to send. */
export interface MailLink {
  to: string[];
  subject: string;
  /** Plain text: a mail link can't carry a design. */
  text: string;
  cc?: string;
  bcc?: string;
  /** Puts your own address in To and everyone else in BCC. */
  myInbox?: string;
  /** The people in CC go to BCC instead, so readers don't see them. */
  hideCc?: boolean;
}

/** Some mail apps cut a link that's longer than this. */
export const LONG_LINK = 2000;

const addresses = (text = '') => text.split(/[\s,;]+/).filter(Boolean);
const encoded = (list: string[]) => list.map((a) => encodeURIComponent(a).replace(/%40/g, '@')).join(',');

export function mailLink({ to, subject, text, cc, bcc, myInbox, hideCc }: MailLink): string {
  const inbox = addresses(myInbox);
  const [open, hidden] = [hideCc ? [] : addresses(cc), [...addresses(bcc), ...(hideCc ? addresses(cc) : []), ...(inbox.length > 0 ? to : [])]];
  const parts = [
    open.length > 0 && `cc=${encoded(open)}`,
    hidden.length > 0 && `bcc=${encoded(hidden)}`,
    subject && `subject=${encodeURIComponent(subject.replace(/\s+/g, ' ').trim())}`,
    text && `body=${encodeURIComponent(text.replace(/\r?\n/g, '\r\n'))}`,
  ].filter(Boolean);
  return `mailto:${encoded(inbox.length > 0 ? inbox : to)}${parts.length > 0 ? `?${parts.join('&')}` : ''}`;
}
