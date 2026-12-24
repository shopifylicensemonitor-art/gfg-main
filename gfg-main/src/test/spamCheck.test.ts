import { describe, it, expect } from 'vitest';
import { checkSpam } from '@/lib/spamCheck';

const CLEAN_BODY =
  '<p>Hi {{name}},</p><p>I noticed your store sells handmade candles and wanted to ask how you handle wholesale orders today. ' +
  'We help small brands manage repeat stockist orders without spreadsheets.</p><p>Would a short call next week be useful?</p>' +
  "<p>Thanks,<br>Sam</p><p>Not interested? Reply STOP and I won't email again.</p>";

describe('checkSpam', () => {
  it('rates a plain, personal email as good', () => {
    const r = checkSpam('Wholesale orders at {{company}}', CLEAN_BODY);
    expect(r.rating).toBe('good');
    expect(r.issues.filter(i => i.severity === 'high')).toHaveLength(0);
  });

  it('flags caps, exclamation marks, trigger words and a missing opt-out', () => {
    const r = checkSpam('FREE MONEY!!! ACT NOW', '<p>Click here to get paid. 100% free, guaranteed!</p>');
    expect(r.rating).toBe('poor');
    const ids = r.issues.map(i => i.id);
    expect(ids).toEqual(expect.arrayContaining(['subject-caps', 'subject-exclaim', 'trigger-words', 'no-unsubscribe']));
    expect(r.triggerWords).toEqual(expect.arrayContaining(['free money', 'act now', 'click here', 'guaranteed']));
  });

  it('does not treat placeholders or spintax as problems, but catches broken braces', () => {
    const ok = checkSpam('{Hi|Hello} {{name}}', CLEAN_BODY);
    expect(ok.issues.map(i => i.id)).not.toContain('spintax-broken');
    const broken = checkSpam('{Hi|Hello {{name}}', CLEAN_BODY);
    expect(broken.issues.map(i => i.id)).toContain('spintax-broken');
  });

  it('flags link shorteners and fake reply prefixes', () => {
    const r = checkSpam('Re: our chat', CLEAN_BODY.replace('</p>', ' https://bit.ly/abc</p>'));
    const ids = r.issues.map(i => i.id);
    expect(ids).toContain('links-shortener');
    expect(ids).toContain('subject-fake-reply');
  });

  it('lets a follow-up be a short reply', () => {
    const body = '<p>Did you see my last email?</p><p><a href="{{unsubscribe_link}}">Stop these</a></p>';
    expect(checkSpam('Re: Wholesale orders', body, { reply: true }).issues).toEqual([]);
    expect(checkSpam('Re: Wholesale orders', body).issues.map(i => i.id)).toEqual(['subject-fake-reply', 'body-short']);
  });
});
