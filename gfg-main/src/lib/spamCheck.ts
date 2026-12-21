/**
 * spamCheck.ts — Scores an email's subject and body for things that
 * commonly push mail into spam folders, and explains how to fix each one.
 *
 * Score: 0 = clean, higher = worse. Rating: good (< 3), fair (3–6), poor (> 6).
 * This is a heuristic guide, not a guarantee of inbox placement.
 */

export type SpamSeverity = 'high' | 'medium' | 'low';

export interface SpamIssue {
  id: string;
  severity: SpamSeverity;
  message: string;
  fix: string;
  points: number;
}

export interface SpamReport {
  score: number;
  rating: 'good' | 'fair' | 'poor';
  issues: SpamIssue[];
  triggerWords: string[];
}

// Phrases that spam filters and readers associate with junk mail.
const TRIGGER_PHRASES: [string, number][] = [
  ['100% free', 2], ['act now', 1.5], ['apply now', 1], ['as seen on', 1], ['buy now', 1.5],
  ['call now', 1], ['cash bonus', 2], ['cheap', 1], ['click here', 1.5], ['click below', 1],
  ['congratulations', 1], ['dear friend', 1.5], ['double your', 2], ['earn extra cash', 2],
  ['earn money', 2], ['eliminate debt', 2], ['exclusive deal', 1], ['extra income', 2],
  ['fast cash', 2], ['free access', 1.5], ['free gift', 1.5], ['free money', 2.5],
  ['free trial', 1], ['get paid', 1.5], ['guaranteed', 1.5], ['incredible deal', 1.5],
  ['limited time', 1], ['lowest price', 1.5], ['make money', 2], ['million dollars', 2.5],
  ['miracle', 1.5], ['no catch', 1.5], ['no cost', 1], ['no credit check', 2], ['no fees', 1],
  ['no obligation', 1], ['once in a lifetime', 1.5], ['order now', 1.5], ['risk-free', 1.5],
  ['risk free', 1.5], ['save big', 1], ['special promotion', 1], ['this is not spam', 3],
  ['urgent', 1.5], ['winner', 1.5], ['you have been selected', 2.5], ["you're a winner", 2.5],
  ['100% satisfied', 1.5], ['best price', 1], ['bonus', 0.5], ['cash', 0.5], ['credit card', 1],
  ['crypto', 1], ['bitcoin', 1], ['investment opportunity', 2], ['work from home', 1.5],
  ['weight loss', 2], ['viagra', 3], ['casino', 2.5], ['lottery', 2.5], ['inheritance', 2.5],
  ['wire transfer', 2], ['password', 1], ['verify your account', 2.5], ['account suspended', 2.5],
];

const URL_SHORTENERS = /\b(bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|is\.gd|buff\.ly|rebrand\.ly|cutt\.ly|shorturl\.at)\//i;
const UNSUBSCRIBE_RE = /unsubscribe|opt[\s-]?out|stop receiving|no longer wish|remove me|reply\s+["']?stop/i;

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Remove {{placeholders}} and expand spintax to its first option, so neither is mistaken for content. */
function normalizeTemplate(text: string): string {
  let out = text.replace(/\{\{\s*[\w.-]+\s*\}\}/g, 'name');
  const spin = /\{([^{}]*\|[^{}]*)\}/;
  let m: RegExpMatchArray | null;
  let guard = 0;
  while ((m = out.match(spin)) && guard++ < 500) {
    out = out.slice(0, m.index!) + m[1].split('|')[0] + out.slice(m.index! + m[0].length);
  }
  return out;
}

function bracesBalanced(text: string): boolean {
  let depth = 0;
  for (const ch of text.replace(/\{\{|\}\}/g, '')) {
    if (ch === '{') depth++;
    if (ch === '}') depth--;
    if (depth < 0) return false;
  }
  return depth === 0;
}

export function checkSpam(subjectRaw: string, bodyHtmlRaw: string, bodyPlainRaw = ''): SpamReport {
  const issues: SpamIssue[] = [];
  const add = (id: string, severity: SpamSeverity, points: number, message: string, fix: string) =>
    issues.push({ id, severity, points, message, fix });

  const subject = normalizeTemplate(subjectRaw || '').trim();
  const bodyHtml = normalizeTemplate(bodyHtmlRaw || '');
  const bodyText = stripHtml(bodyHtml) || normalizeTemplate(bodyPlainRaw || '').trim();
  const allText = `${subject} ${bodyText}`.toLowerCase();

  // --- Subject ---------------------------------------------------------
  if (!subject) {
    add('subject-empty', 'high', 3, 'Subject line is empty.', 'Write a short, specific subject (3–9 words).');
  } else {
    if (subject.length > 70) add('subject-long', 'low', 0.5, `Subject is ${subject.length} characters; phones cut it off around 40–60.`, 'Shorten it to under 60 characters.');
    if (subject.length < 4) add('subject-short', 'low', 0.5, 'Subject is very short.', 'Say what the email is about in a few words.');
    const letters = subject.replace(/[^A-Za-z]/g, '');
    const upper = subject.replace(/[^A-Z]/g, '');
    if (letters.length >= 6 && upper.length / letters.length > 0.5) {
      add('subject-caps', 'high', 2.5, 'Subject is mostly CAPITAL LETTERS.', 'Use normal sentence case.');
    }
    const bangs = (subject.match(/!/g) || []).length;
    if (bangs >= 2) add('subject-exclaim', 'medium', 1.5, `Subject has ${bangs} exclamation marks.`, 'Use at most one, ideally none.');
    if (/^\s*(re|fw|fwd)\s*:/i.test(subject)) add('subject-fake-reply', 'high', 2.5, 'Subject starts with "Re:" or "Fwd:" but this is a first email.', 'Remove the fake reply prefix — filters and readers treat it as deceptive.');
    if (/[$€£]\s?\d|\d+\s?%\s?off/i.test(subject)) add('subject-money', 'medium', 1, 'Subject mentions prices or discounts.', 'Move pricing into the body.');
  }

  // --- Trigger words ---------------------------------------------------
  const triggerWords: string[] = [];
  let triggerPoints = 0;
  for (const [phrase, weight] of TRIGGER_PHRASES) {
    const re = new RegExp(`(^|[^a-z])${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`, 'i');
    if (re.test(allText)) {
      triggerWords.push(phrase);
      triggerPoints += weight;
    }
  }
  if (triggerWords.length > 0) {
    add('trigger-words', triggerPoints >= 3 ? 'high' : 'medium', Math.min(triggerPoints, 5),
      `Spam trigger phrases: ${triggerWords.map(w => `"${w}"`).join(', ')}.`,
      'Reword these in plain, specific language.');
  }

  // --- Body ------------------------------------------------------------
  const words = bodyText.split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    add('body-empty', 'high', 3, 'Email body is empty.', 'Add your message.');
  } else {
    if (words.length < 20) add('body-short', 'low', 0.5, `Body is only ${words.length} words.`, 'Very short emails with a link look like spam; add a sentence or two of context.');
    if (words.length > 350) add('body-long', 'low', 0.5, `Body is ${words.length} words.`, 'Cold emails do best under ~150 words.');
    const capsWords = words.filter(w => w.length >= 4 && /^[A-Z]+$/.test(w)).length;
    if (capsWords / words.length > 0.1 && capsWords >= 3) add('body-caps', 'medium', 1.5, `${capsWords} words are in ALL CAPS.`, 'Use normal case; emphasise with wording instead.');
    const bangs = (bodyText.match(/!/g) || []).length;
    if (bangs >= 4) add('body-exclaim', 'medium', 1, `${bangs} exclamation marks in the body.`, 'Cut them down to one or two.');
  }

  const links = bodyHtml.match(/https?:\/\/[^\s"'<>]+/gi) || [];
  if (links.length > 3) add('links-many', 'medium', 1.5, `${links.length} links in the email.`, 'Use 1–2 links in a cold email.');
  if (links.some(l => URL_SHORTENERS.test(l))) add('links-shortener', 'high', 2.5, 'Uses a link shortener (bit.ly etc.).', 'Link to your full domain; shorteners are heavily abused by spammers.');
  if (links.some(l => /^https?:\/\/\d{1,3}(\.\d{1,3}){3}/.test(l))) add('links-ip', 'high', 3, 'Links point to a raw IP address.', 'Link to a proper domain name.');
  if (/<a[^>]+href=["']https?:\/\/([^/"']+)[^>]*>\s*https?:\/\/(?!\1)/i.test(bodyHtml)) {
    add('links-mismatch', 'high', 2.5, 'A link shows one web address but goes to another.', 'Make the visible URL match where the link goes.');
  }

  const images = (bodyHtml.match(/<img\b/gi) || []).length;
  if (images > 0 && words.length < 40) add('image-heavy', 'high', 2, 'Mostly images with little text.', 'Add real text; image-only emails are a classic spam pattern.');
  if (images > 3) add('images-many', 'low', 0.5, `${images} images.`, 'Plain, mostly-text emails land better for outreach.');

  if (/<font[^>]+color=["']?(red|#f00|#ff0000)/i.test(bodyHtml) || /font-size:\s*(2[4-9]|[3-9]\d)px/i.test(bodyHtml)) {
    add('loud-formatting', 'low', 0.5, 'Large or red text formatting.', 'Keep formatting simple.');
  }
  if (/<form\b|<script\b|<iframe\b/i.test(bodyHtmlRaw)) add('unsafe-html', 'high', 3, 'Contains a form, script or iframe.', 'Remove it — mail clients block these and filters penalise them.');

  if (!UNSUBSCRIBE_RE.test(`${bodyText} ${bodyPlainRaw}`)) {
    add('no-unsubscribe', 'high', 2, 'No way to opt out.', 'Add a line like "Reply STOP and I won\'t email again" — it is required for marketing email in the US, UK and EU.');
  }
  if (!bodyPlainRaw.trim() && bodyHtmlRaw.trim()) {
    add('no-plain-text', 'low', 0.5, 'No plain-text version.', 'Fill in the plain-text fallback.');
  }

  // --- Template problems ----------------------------------------------
  if (!bracesBalanced(`${subjectRaw} ${bodyHtmlRaw}`)) {
    add('spintax-broken', 'high', 2, 'Unbalanced { } braces — spintax or placeholders will show raw.', 'Check every { has a matching }.');
  }
  if (/\{\{\s*\}\}|\[\s*(name|first ?name|company)\s*\]/i.test(`${subjectRaw} ${bodyHtmlRaw}`)) {
    add('placeholder-broken', 'medium', 1.5, 'Empty or unfilled placeholder like {{}} or [Name].', 'Use a {{field}} that exists in your contact list.');
  }

  const order: Record<SpamSeverity, number> = { high: 0, medium: 1, low: 2 };
  issues.sort((a, b) => order[a.severity] - order[b.severity] || b.points - a.points);
  const score = Math.round(Math.min(10, issues.reduce((s, i) => s + i.points, 0)) * 10) / 10;
  return { score, rating: score < 3 ? 'good' : score <= 6 ? 'fair' : 'poor', issues, triggerWords };
}
