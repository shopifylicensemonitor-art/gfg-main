const test = require('node:test');
const assert = require('node:assert/strict');
const { verifyEmails, suggestDomain } = require('../lib/emailVerify');

// Fake DNS so the tests never touch the network.
const fakeResolver = {
  async resolveMx(domain) {
    if (domain === 'gmail.com' || domain === 'acme.com' || domain === 'gmial.com') return [{ exchange: 'mx.' + domain, priority: 10 }];
    if (domain === 'nullmx.com') return [{ exchange: '', priority: 0 }];
    if (domain === 'slowdns.com') throw Object.assign(new Error('timeout'), { code: 'ETIMEOUT' });
    throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' });
  },
  async resolve4() {
    throw Object.assign(new Error('no data'), { code: 'ENODATA' });
  },
};

const statusOf = async (emails) => {
  const { results, summary } = await verifyEmails(emails, { resolver: fakeResolver });
  return { map: Object.fromEntries(results.map((r) => [r.input, r])), summary };
};

test('classifies syntax, disposable, role, typo and DNS outcomes', async () => {
  const { map } = await statusOf([
    'jane@acme.com', 'bad@@acme.com', 'x@mailinator.com', 'info@acme.com',
    'bob@gmial.com', 'ann@nowhere.example', 'z@nullmx.com', 'q@slowdns.com', 'no-reply@acme.com',
  ]);
  assert.equal(map['jane@acme.com'].status, 'valid');
  assert.equal(map['bad@@acme.com'].status, 'invalid');
  assert.equal(map['x@mailinator.com'].status, 'invalid');
  assert.equal(map['info@acme.com'].status, 'valid', 'a shared inbox works like any other');
  assert.equal(map['no-reply@acme.com'].status, 'risky');
  assert.equal(map['bob@gmial.com'].status, 'risky');
  assert.equal(map['bob@gmial.com'].suggestion, 'bob@gmail.com');
  assert.equal(map['ann@nowhere.example'].status, 'invalid');
  assert.equal(map['z@nullmx.com'].status, 'invalid');
  assert.equal(map['q@slowdns.com'].status, 'risky');
});

test('a lookup that goes wrong never makes an address invalid', async () => {
  const fails = (code) => async () => { throw Object.assign(new Error(code), { code }); };
  const check = async (resolver) => (await verifyEmails(['ada@shop.example'], { resolver })).results[0].status;
  assert.equal(await check({ resolveMx: fails('ESERVFAIL'), resolve4: fails('ESERVFAIL') }), 'risky');
  assert.equal(await check({ resolveMx: fails('ENODATA'), resolve4: fails('ETIMEOUT') }), 'risky');
  assert.equal(await check({ resolveMx: fails('ENODATA'), resolve4: async () => ['192.0.2.1'] }), 'risky', 'a website without a mail server');
  assert.equal(await check({ resolveMx: fails('ENODATA'), resolve4: fails('ENODATA') }), 'invalid');
  assert.equal(await check({ resolveMx: fails('ENOTFOUND') }), 'invalid');
  let tries = 0;
  assert.equal(await check({ resolveMx: async () => { tries += 1; if (tries === 1) throw Object.assign(new Error('x'), { code: 'ESERVFAIL' }); return [{ exchange: 'mx' }]; } }), 'valid', 'the second try counts');
});

test('typos are found without calling real providers and companies one', () => {
  for (const real of ['ymail.com', 'email.com', 'me.com', 'aim.com', 'live.ca', 'yahoo.ca', 'hotmail.fr', 'gogo.com', 'tail.com', 'cool.com', 'zoom.com', 'gmx.net']) assert.equal(suggestDomain(real), null, real);
  for (const [typo, right] of [['gmial.com', 'gmail.com'], ['gamil.com', 'gmail.com'], ['gmail.con', 'gmail.com'], ['gmail.co', 'gmail.com'], ['hotmial.com', 'hotmail.com'], ['yaho.com', 'yahoo.com'], ['outlok.com', 'outlook.com'], ['iclod.com', 'icloud.com'], ['aol.con', 'aol.com']]) assert.equal(suggestDomain(typo), right);
});

test('Gmail names follow Gmail’s rules', async () => {
  const { results } = await verifyEmails(['maya_smith@gmail.com', 'bo@gmail.com', 'm.a.y.a.smith+shop@gmail.com', 'maya_smith@acme.com'], { checkDns: false });
  assert.deepEqual(results.map((r) => r.status), ['invalid', 'risky', 'valid', 'valid']);
});

test('normalises case and whitespace and counts duplicates', async () => {
  const { map, summary } = await statusOf(['Jane@Acme.com', ' jane@acme.com ']);
  assert.equal(map['Jane@Acme.com'].email, 'jane@acme.com');
  assert.equal(map[' jane@acme.com '].duplicate, true);
  assert.equal(summary.duplicates, 1);
});

const { resolveSmtpSecurity, explainSmtpError } = require('../lib/smtpConfig');

test('SMTP SSL setting follows the port', () => {
  assert.deepEqual(resolveSmtpSecurity(587, true), { port: 587, secure: false });
  assert.deepEqual(resolveSmtpSecurity('465', false), { port: 465, secure: true });
  assert.deepEqual(resolveSmtpSecurity(undefined, false), { port: 587, secure: false });
  assert.deepEqual(resolveSmtpSecurity(2525, 'false'), { port: 2525, secure: false });
  assert.deepEqual(resolveSmtpSecurity(2525, true), { port: 2525, secure: true });
});

test('common SMTP errors get plain advice', () => {
  assert.match(explainSmtpError(new Error('ssl3_get_record:wrong version number')), /port 587 with SSL off/);
  assert.match(explainSmtpError(new Error('Invalid login: 535-5.7.8 Username and Password not accepted')), /app password/);
  assert.match(explainSmtpError(new Error('getaddrinfo ENOTFOUND smtp.gmial.com')), /host not found/);
  for (const [said, plain] of [
    ['550 5.1.1 The email account that you tried to reach does not exist.', /address doesn’t exist/],
    ['550 No such user here', /address doesn’t exist/],
    ['452 4.2.2 The email account that you tried to reach is over quota', /mailbox is full/],
    ['421 4.7.0 Temporary problem, try again later', /asked to try again later/],
    ['550 5.4.5 Daily user sending limit exceeded.', /own sending limit/],
    ['550 5.7.26 This mail is unauthenticated', /SPF and DKIM/],
    ['554 Message rejected as spam', /possible spam/],
    ['554 Something nobody has seen before', /^554 Something nobody has seen before$/],
  ]) assert.match(explainSmtpError(new Error(said)), plain, said);
});

test('common mistakes in names are caught, with the right address offered', async () => {
  const cases = {
    'www.info@acme.com': ['risky', 'info@acme.com'], 'u003einfo@acme.com': ['invalid', 'info@acme.com'], 'logo@2x.png': ['invalid', null],
    'ada@gmail.comgmail.com': ['invalid', 'ada@gmail.com'], 'ada@gmail.comphone': ['invalid', 'ada@gmail.com'], 'ada@shop.com.com': ['invalid', 'ada@shop.com'],
    '5551234567info@acme.com': ['risky', 'info@acme.com'], 'ada (at) acme (dot) com': ['invalid', 'ada@acme.com'], 'ada @acme.com': ['invalid', 'ada@acme.com'],
    'ada.lovelace.@acme.com': ['invalid', 'ada.lovelace@acme.com'], 'yourname@acme.com': ['invalid', null], 'x@sentry.io': ['invalid', null], 'ada@example.com': ['invalid', null],
    'test@acme.com': ['risky', null], 'aaaaa@acme.com': ['risky', null], "o'brien@outlook.com": ['risky', null], 'postmaster@gmail.com': ['invalid', null],
    // Real ones that only look odd.
    'ada.b@yahoo.com.au': ['valid', null], 'ada@live.community': ['valid', null], '12345678@qq.com': ['valid', null], '2020vision@acme.com': ['valid', null],
    'ada-l@yahoo.com': ['valid', null], "o'brien@acme.com": ['valid', null], 'ada+news@acme.com': ['valid', null], 'ada@mystore.com': ['valid', null],
  };
  const { results } = await verifyEmails(Object.keys(cases), { checkDns: false });
  assert.deepEqual(Object.fromEntries(results.map((r) => [r.input, [r.status, r.suggestion]])), cases);
});

test('spellings of one mailbox are recognised, and only those', () => {
  const { sameMailboxKey } = require('../lib/addressRules');
  const same = (a, b) => sameMailboxKey(a) === sameMailboxKey(b);
  assert.ok(same('Ada.Love+shop@googlemail.com', 'adalove@gmail.com'));
  assert.ok(same('ada+x@outlook.com', 'ada@outlook.com'));
  assert.ok(same('ada@me.com', 'ada@icloud.com'));
  assert.ok(!same('ada.love@acme.com', 'adalove@acme.com'), 'dots count outside Gmail');
  assert.ok(!same('ada@acme.com', 'ada@acme.org'));
});

test('a bounce only counts when nobody is at that address', () => {
  const { addressesIn } = require('../lib/bounces');
  const report = (status, said) => `Reporting-MTA: dns; googlemail.com\r\n\r\nFinal-Recipient: rfc822; Gone@shop.com\r\nAction: failed\r\nStatus: ${status}\r\nDiagnostic-Code: smtp; ${said}\r\n`;
  assert.deepEqual(addressesIn({ report: report('5.1.1', '550-5.1.1 The email account that you tried to reach does not exist.') }), ['gone@shop.com']);
  assert.deepEqual(addressesIn({ report: report('5.0.0', '550 No such user here') }), ['gone@shop.com']);
  assert.deepEqual(addressesIn({ report: report('5.2.2', '552 5.2.2 Mailbox full') }), []);
  assert.deepEqual(addressesIn({ report: report('5.7.1', '550 5.7.1 Message rejected as spam') }), []);
  assert.deepEqual(addressesIn({ report: report('4.4.1', 'Connection timed out').replace('Action: failed', 'Action: delayed') }), []);
  assert.deepEqual(addressesIn({ failed: 'gone@shop.com', text: 'Address not found. Your message wasn’t delivered because the address couldn’t be found.' }), ['gone@shop.com']);
  assert.deepEqual(addressesIn({ failed: 'gone@shop.com', text: 'The recipient’s inbox is full.' }), []);
});
