import { describe, expect, it } from 'vitest';
import { asPlain } from './emailHtml';
import { cleanGoals, milestoneBetween, momentFor, NO_GOALS } from './goals';
import { mailLink } from './mailLink';
import { asCsv, peopleIn, readPeople, websiteOf } from './quickPeople';

const emails = (text: string) => readPeople(text).people.map((p) => p.email);

describe('reading people', () => {
  it('takes addresses one per line, in a row, and with names', () => {
    expect(emails('a@shop.com\nB@shop.com\n\n')).toEqual(['a@shop.com', 'b@shop.com']);
    expect(emails('a@shop.com, b@shop.com; c@shop.com d@shop.com')).toEqual(['a@shop.com', 'b@shop.com', 'c@shop.com', 'd@shop.com']);
    expect(readPeople('Ada Obi <ada@shop.com>\nTom: tom@shop.com\nlena@shop.com (Lena)\nmaya@shop.com').people.map((p) => p.fields.first_name)).toEqual(['Ada Obi', 'Tom', 'Lena', undefined]);
  });

  it('counts doubles and addresses that can’t work', () => {
    const { people, duplicates } = readPeople('a@shop.com\nA@SHOP.com\ntom@shop\nnot an address');
    expect(duplicates).toBe(1);
    expect(people.map((p) => [p.email, p.ok])).toEqual([['a@shop.com', true], ['tom@shop', false]]);
  });

  it('reads a table, whatever its columns are called', () => {
    const found = readPeople('Name;Contact;Company;City\nAda;ada@shop.com;"Blue; Door";Lagos\nTom;tom@shop.com;;Abuja');
    expect(found.columns).toEqual({ Name: 'first_name', Contact: 'email', Company: 'store_name', City: 'city' });
    expect(found.people[0]).toEqual({ email: 'ada@shop.com', ok: true, fields: { first_name: 'Ada', store_name: 'Blue; Door', city: 'Lagos' } });
    expect(found.people[1].fields).toEqual({ first_name: 'Tom', city: 'Abuja' });
    // Another choice of columns, and one left out.
    expect(peopleIn(found.table!, { ...found.columns, City: 'niche', Name: 'skip' }).people[0].fields).toEqual({ store_name: 'Blue; Door', niche: 'Lagos' });
    // Remembered from last time.
    expect(readPeople('Email,City\na@shop.com,Lagos', { City: 'niche' }).columns).toEqual({ Email: 'email', City: 'niche' });
  });

  it('never drops a column, and says which ones it doesn’t know', () => {
    // Same detail twice, a title without Latin letters, a built-in name, and cells past the last title.
    const found = readPeople('Email,Website,Company,Store name,Shop,名前,Date\na@shop.com,shop.com,Blue Ltd,Blue,Blue shop,Ada,12 May,VIP');
    expect(found.columns).toEqual({ Email: 'email', Website: 'website', Company: 'company', 'Store name': 'store_name', Shop: 'shop', 名前: 'column_6', Date: 'date_2', Column_8: 'column_8' });
    expect(Object.values(found.people[0].fields)).toEqual(['shop.com', 'Blue Ltd', 'Blue', 'Blue shop', 'Ada', '12 May', 'VIP']);
    expect(found.unknown).toEqual(['Website', 'Company', 'Shop', '名前', 'Date', 'Column_8']);
    // Told once, it doesn't ask again. One left out before is asked about, not dropped.
    const again = readPeople('Email,City,Size\na@shop.com,Lagos,5', { City: 'city', Size: 'skip' });
    expect([again.columns, again.unknown]).toEqual([{ Email: 'email', City: 'city', Size: 'size' }, ['Size']]);
  });

  it('reads a table without a title row, and one with two address columns', () => {
    expect(readPeople('ada@shop.com,Ada\ntom@shop.com,Tom').people).toHaveLength(2);
    const { columns } = readPeople('Email,Owner email\na@shop.com,b@shop.com');
    expect(Object.values(columns!).filter((c) => c === 'email')).toHaveLength(1);
  });

  it('finds a website, but not for a free mailbox', () => {
    expect(websiteOf({ email: 'ada@shop.com', fields: {}, ok: true })).toBe('https://shop.com');
    expect(websiteOf({ email: 'ada@gmail.com', fields: { store_name: 'Blue Door' }, ok: true })).toBe('');
    expect(websiteOf({ email: 'ada@gmail.com', fields: { website: 'bluedoor.com' }, ok: true })).toBe('https://bluedoor.com');
  });

  it('writes a spreadsheet that can’t run formulas', () => {
    expect(asCsv([{ email: 'a@shop.com', fields: { note: '=1+1', store_name: 'Blue, Door' }, ok: true }])).toBe('email,note,store_name\r\na@shop.com,\'=1+1,"Blue, Door"');
  });
});

describe('an email for a mail app', () => {
  it('keeps paragraphs, lists and links, and leaves the unsubscribe link out', () => {
    const html = '<p>Hi {{first_name}},<br>one</p>\n<p>See <a href="https://x.example/a">my page</a> or <a href="https://y.example">https://y.example</a></p><ul><li>First</li><li>Second</li></ul><p><a href="{{unsubscribe_link}}">Unsubscribe</a></p>';
    expect(asPlain(html)).toBe('Hi {{first_name}},\none\n\nSee my page (https://x.example/a) or https://y.example\n\n- First\n- Second');
    expect(asPlain('<div>One</div><div>Two</div><div><br></div><div>Three</div>')).toBe('One\nTwo\n\nThree');
  });

  it('puts people where you asked', () => {
    const base = { to: ['ada+x@shop.com'], subject: 'A & B?', text: 'One\nTwo' };
    expect(mailLink(base)).toBe('mailto:ada%2Bx@shop.com?subject=A%20%26%20B%3F&body=One%0D%0ATwo');
    expect(mailLink({ ...base, subject: '', text: '', cc: 'c@x.com', bcc: 'b@x.com; d@x.com' })).toBe('mailto:ada%2Bx@shop.com?cc=c@x.com&bcc=b@x.com,d@x.com');
    expect(mailLink({ ...base, subject: '', text: '', cc: 'c@x.com', hideCc: true, myInbox: 'me@x.com' })).toBe('mailto:me@x.com?bcc=c@x.com,ada%2Bx@shop.com');
  });
});

describe('goals', () => {
  const goals = { ...NO_GOALS, goal: 30, every: 10, before: 2, after: 3 };
  it('says something once at each point, also when a group jumps past it', () => {
    const said = Array.from({ length: 30 }, (_, i) => momentFor(i, i + 1, goals)?.sound ?? '').map((s, i) => s && `${i + 1} ${s}`).filter(Boolean);
    expect(said).toEqual(['8 warning', '10 alarm', '13 followup', '18 warning', '20 alarm', '23 followup', '28 warning', '30 goal']);
    expect(momentFor(5, 25, goals)?.title).toBe('20 emails today');
    expect(momentFor(12, 12, goals)).toBeNull();
    expect(momentFor(9, 10, { ...goals, every: 0 })).toBeNull();
  });
  it('fills in what is missing or damaged', () => {
    expect(cleanGoals(null)).toEqual(NO_GOALS);
    expect(cleanGoals({ goal: '50', every: 'x', quiet: 900, tone: 'loud' })).toEqual({ ...NO_GOALS, goal: 50, quiet: 60 });
  });
  it('knows the round numbers', () => {
    expect(milestoneBetween(9, 10)).toBe(10);
    expect(milestoneBetween(40, 260)).toBe(250);
    expect(milestoneBetween(10, 24)).toBeNull();
  });
});
