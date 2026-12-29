/**
 * Sending from a mailbox's other addresses, finding answers that took a detour,
 * learning from bounces, and noticing a mailbox that stopped working. Google is
 * played by a stand-in, so nothing here contacts anyone.
 */
process.env.USE_SQLITE = 'true';
process.env.DATABASE_URL = '';
process.env.ENABLE_SCHEDULER = 'false';
process.env.JWT_SECRET = 'mailbox-test-secret';
process.env.AI_ENCRYPTION_KEY = '';
process.env.GOOGLE_CLIENT_ID = 'test';
process.env.GOOGLE_CLIENT_SECRET = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOUR = 3600 * 1000;
const { google } = require('../lib/google');
const gmail = { sendAs: [], sent: [], inbox: [], fails: null };
const usedCodes = new Set(['spent']); // like Google's, each code works once
require('../lib/googleOAuth').createOAuth2Client = () => ({
  setCredentials() {},
  generateAuthUrl: ({ state }) => `https://google.example/?state=${encodeURIComponent(state)}`,
  getToken: async (code) => {
    if (usedCodes.has(code)) throw new Error('invalid_grant');
    usedCodes.add(code);
    return { tokens: { access_token: 'a', refresh_token: 'r', id_token: gmail.idToken, expiry_date: Date.now() + HOUR } };
  },
});
google.oauth2 = () => ({ userinfo: { get: async () => ({ data: { email: 'new-box@example.com' } }) } });
google.gmail = () => ({
  users: {
    getProfile: async () => { if (gmail.fails) throw new Error(gmail.fails); return { data: {} }; },
    settings: { sendAs: { list: async () => ({ data: { sendAs: gmail.sendAs } }) } },
    messages: {
      send: async ({ requestBody }) => { gmail.sent.push({ ...requestBody, text: Buffer.from(requestBody.raw, 'base64url').toString('utf8') }); return { data: { id: `s${gmail.sent.length}`, threadId: `t${gmail.sent.length}` } }; },
      list: async ({ q }) => ({ data: { messages: q.includes('is:unread') ? gmail.inbox.map((m) => ({ id: m.id, threadId: m.threadId })) : [] } }),
      get: async ({ id }) => ({ data: gmail.inbox.find((m) => m.id === id) }),
    },
  },
});

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'peak-mailbox-'));
process.env.SQLITE_PATH = path.join(dir, 'test.db');
const { getDb } = require('../db');
const { startSession } = require('../lib/sessions');
const { encrypt } = require('../lib/secrets');
const { checkMailbox, checkDueMailboxes } = require('../lib/mailbox');
const { homeData } = require('../lib/dashboard');
const { syncInboxes } = require('../routes/inbox');
const { processNextItem } = require('../scheduler');

let db; let server; let base; let next = 1;
const insert = async (table, row) => Number((await db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).run(...Object.values(row))).lastInsertRowid);
const person = async () => { const email = `u${next++}@example.com`; return { id: await insert('users', { email, name: 'U', role: 'user' }), email }; };
const mailbox = (userId, more = {}) => insert('accounts', { user_id: userId, email: `box${next++}@example.com`, type: 'oauth', access_token: encrypt('a'), refresh_token: encrypt('r'), token_expiry: Date.now() + HOUR, min_gap_seconds: 0, max_gap_seconds: 0, ...more });
const one = (sql, ...p) => db.prepare(sql).get(...p);
const VERIFIED = [
  { sendAsEmail: 'main@example.com', isPrimary: true, isDefault: false },
  { sendAsEmail: 'Sales@brand.example', displayName: 'Brand Sales', verificationStatus: 'accepted', isDefault: true },
  { sendAsEmail: 'waiting@brand.example', verificationStatus: 'pending' },
];
async function call(user, method, url, body) {
  const token = await startSession(db, { id: user.id, email: user.email, role: 'user' }, { headers: {}, ip: '127.0.0.1' });
  const res = await fetch(base + url, { method, headers: { Authorization: `Bearer ${token.token || token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* a page */ }
  return { status: res.status, body: json, text };
}
async function campaign(userId, box, email, more = {}) {
  const campaignId = await insert('campaigns', { user_id: userId, contact_list: '', name: 'C', subject: 'Hello', body_html: '<p>Hi</p>', status: 'sending', start_time: '00:00', end_time: '23:59' });
  await insert('campaign_recipients', { campaign_id: campaignId, recipient_email: email }).catch(() => {});
  const id = await insert('queue', { campaign_id: campaignId, account_id: box, recipient_email: email, status: 'pending', scheduled_at: new Date(Date.now() - HOUR).toISOString(), user_id: userId, ...more });
  return { campaignId, id };
}
const mail = (id, headers, text = 'Hello', more = {}) => ({ id, threadId: `new-${id}`, payload: { mimeType: 'text/plain', headers: Object.entries(headers).map(([name, value]) => ({ name, value })), body: { data: Buffer.from(text).toString('base64url') }, ...more } });

test.before(async () => {
  db = await getDb();
  server = require('../app').listen(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.closeAllConnections(); server.close(); setTimeout(() => process.exit(), 200).unref(); });

test('a mailbox sends from the Gmail address you pick, and only from verified ones', async () => {
  const user = await person();
  const box = await mailbox(user.id, { email: 'main@example.com' });
  gmail.sendAs = VERIFIED;
  assert.equal((await call(user, 'GET', '/api/accounts')).body[0].aliases, null, 'nothing is looked up before you ask');
  const found = await call(user, 'POST', `/api/accounts/${box}/addresses/refresh`);
  assert.deepEqual(found.body.aliases.map((a) => a.email), ['sales@brand.example']);

  for (const bad of ['boss@bank.example', 'waiting@brand.example']) assert.equal((await call(user, 'PUT', `/api/accounts/${box}/addresses`, { send_as: bad })).status, 400, bad);
  assert.equal((await call(user, 'PUT', `/api/accounts/${box}/addresses`, { reply_to: 'boss@bank.example' })).status, 400);
  assert.equal((await call(await person(), 'PUT', `/api/accounts/${box}/addresses`, { send_as: '' })).status, 404, 'not someone else’s');
  assert.equal((await call(user, 'PUT', `/api/accounts/${box}/addresses`, { send_as: 'sales@brand.example', reply_to: 'main@example.com' })).status, 200);

  const { id } = await campaign(user.id, box, 'lead@shop.example');
  await processNextItem({ userId: user.id });
  const { text } = gmail.sent.at(-1);
  assert.match(text, /^From: "Brand Sales" <sales@brand\.example>/m);
  assert.match(text, /^Reply-To: main@example\.com/m);
  assert.match((await one('SELECT sent_message_id FROM queue WHERE id = ?', id)).sent_message_id, /@brand\.example>$/);
  assert.equal((await call(user, 'GET', '/api/accounts')).body[0].send_as, 'sales@brand.example');
});

test('a new mailbox starts with the address and name Gmail was already set to', async () => {
  const user = await person();
  gmail.sendAs = VERIFIED;
  const { body } = await call(user, 'POST', '/api/accounts/auth-url');
  const state = new URL(body.url).searchParams.get('state');
  await call(user, 'GET', `/api/accounts/callback?code=x&state=${encodeURIComponent(state)}`);
  const saved = await one('SELECT send_as, checked_at FROM accounts WHERE user_id = ?', user.id);
  assert.equal(saved.send_as, 'sales@brand.example');
  assert.ok(saved.checked_at);
});

test('the address in Google’s answer saves asking Google for it again', async () => {
  const user = await person();
  const state = new URL((await call(user, 'POST', '/api/accounts/auth-url')).body.url).searchParams.get('state');
  gmail.idToken = require('jsonwebtoken').sign({ email: 'named@example.com' }, 'google');
  await fetch(`${base}/api/accounts/callback?code=named&state=${encodeURIComponent(state)}`);
  gmail.idToken = undefined;
  assert.equal((await one('SELECT email FROM accounts WHERE user_id = ?', user.id)).email, 'named@example.com');
});

test('opening Google’s answer twice shows that it worked, and a spent code says what to do', async () => {
  const start = async (user) => new URL((await call(user, 'POST', '/api/accounts/auth-url')).body.url).searchParams.get('state');
  const finish = async (code, state) => (await fetch(`${base}/api/accounts/callback?code=${code}&state=${encodeURIComponent(state)}`)).text();
  await db.prepare("DELETE FROM accounts WHERE email = 'new-box@example.com'").run();

  const user = await person();
  const state = await start(user);
  const pages = await Promise.all([finish('twice', state), finish('twice', state)]);
  pages.push(await finish('twice', state)); // the phone reopens the tab
  for (const page of pages) assert.match(page, /Gmail connected/);
  assert.equal((await one('SELECT COUNT(*) AS n FROM accounts WHERE user_id = ?', user.id)).n, 1);

  const other = await person();
  const page = await finish('spent', await start(other));
  assert.match(page, /Gmail not connected/);
  assert.match(page, /press Connect Gmail again/);
  assert.doesNotMatch(page, /invalid_grant|new-box@example/);
  assert.match(page, /history\.replaceState/, 'a reload must not send the code again');
});

test('an answer from another address or through a forwarder is matched to the email it answers', async () => {
  const user = await person();
  const box = await mailbox(user.id, { aliases: JSON.stringify([{ email: 'sales@brand.example', name: 'Brand' }]) });
  const sentTo = (email, mid) => campaign(user.id, box, email, { status: 'sent', sent_message_id: mid, thread_id: `old-${mid}` });
  const other = await sentTo('info@one.example', '<one@x>');
  const viaService = await sentTo('ada@two.example', '<two@x>');
  const tagged = await sentTo('bob@three.example', '<three@x>');
  for (const c of [other, viaService, tagged]) await insert('queue', { campaign_id: c.campaignId, account_id: box, recipient_email: (await one('SELECT recipient_email FROM queue WHERE id = ?', c.id)).recipient_email, status: 'pending', user_id: user.id });
  gmail.inbox = [
    mail('m1', { From: 'Owner <owner@private.example>', To: 'sales@brand.example', Subject: 'Hello', References: '<zero@x> <one@x>' }),
    mail('m2', { From: "'Ada' via Team <team@forwarder.example>", 'X-Original-From': 'Ada <ada@two.example>', Subject: 'Hello' }),
    mail('m3', { From: 'bob+work@three.example', Subject: 'Hi' }),
    mail('m4', { From: 'stranger@else.example', 'In-Reply-To': '<unknown@x>', Subject: 'Private' }),
    mail('m5', { From: 'sales@brand.example', Subject: 'Note to self' }),
  ];
  assert.equal((await syncInboxes({ userId: user.id })).newMessages, 3);
  const saved = await db.prepare('SELECT id, sender_email FROM inbox_messages WHERE user_id = ? ORDER BY message_id').all(user.id);
  assert.deepEqual(saved.map((m) => m.sender_email), ['owner@private.example', 'ada@two.example', 'bob@three.example']);
  for (const c of [other, viaService, tagged]) {
    assert.equal((await one('SELECT status FROM campaign_recipients WHERE campaign_id = ?', c.campaignId)).status, 'replied');
    assert.equal(Number((await one("SELECT COUNT(*) AS n FROM queue WHERE campaign_id = ? AND status = 'pending'", c.campaignId)).n), 0);
  }
  // They wrote to the alias, so the answer comes from the alias.
  assert.equal((await call(user, 'GET', `/api/inbox/${saved[0].id}`)).body.reply_from, 'sales@brand.example');
  await call(user, 'POST', `/api/inbox/${saved[0].id}/reply`, { replyBody: 'Thanks' });
  assert.match(gmail.sent.at(-1).text, /^From: "Brand" <sales@brand\.example>/m);
});

test('an address that bounced is left out from then on; a made-up bounce changes nothing', async () => {
  const user = await person();
  const box = await mailbox(user.id);
  await insert('contacts', { user_id: user.id, list_name: 'L', email: 'gone@shop.example' });
  await insert('contacts', { user_id: user.id, list_name: 'L', email: 'fine@shop.example' });
  const gone = await campaign(user.id, box, 'gone@shop.example', { status: 'sent', sent_message_id: '<gone@x>' });
  await campaign(user.id, box, 'fine@shop.example', { status: 'sent', sent_message_id: '<fine@x>' });
  await insert('queue', { campaign_id: gone.campaignId, account_id: box, recipient_email: 'gone@shop.example', status: 'pending', user_id: user.id });
  const report = (to) => ({ parts: [{ mimeType: 'message/delivery-status', body: { data: Buffer.from(`Reporting-MTA: dns; x\r\n\r\nFinal-Recipient: rfc822; ${to}\r\nAction: failed\r\nStatus: 5.1.1\r\n`).toString('base64url') } }] });
  gmail.inbox = [
    mail('b1', { From: 'Mail Delivery Subsystem <mailer-daemon@googlemail.com>', Subject: 'Failure', 'In-Reply-To': '<gone@x>' }, 'Address not found', report('gone@shop.example')),
    mail('b2', { From: 'mailer-daemon@evil.example', Subject: 'Failure' }, 'Address not found', report('fine@shop.example')),
  ];
  assert.equal((await syncInboxes({ userId: user.id })).newMessages, 0);
  assert.deepEqual((await db.prepare('SELECT email, verify_status FROM contacts WHERE user_id = ? ORDER BY email').all(user.id)).map((c) => [c.email, c.verify_status]), [['fine@shop.example', null], ['gone@shop.example', 'invalid']]);
  assert.equal(Number((await one("SELECT COUNT(*) AS n FROM queue WHERE user_id = ? AND status = 'pending'", user.id)).n), 0);
  assert.equal((await one('SELECT status FROM campaign_recipients WHERE campaign_id = ?', gone.campaignId)).status, 'bounced');

  const again = await insert('campaigns', { user_id: user.id, contact_list: '', name: 'Again', subject: 'Hi', body_html: '<p>Hi</p>', status: 'draft' });
  const { reviewCampaign } = require('../lib/campaignLaunch');
  const plan = await reviewCampaign(db, await one('SELECT * FROM campaigns WHERE id = ?', again), { recipients: ['gone@shop.example', 'fine@shop.example'].map((email) => ({ email })) });
  assert.deepEqual([plan.people, plan.skipped.invalid], [1, 1]);

  gmail.inbox = [mail('b3', { From: 'gone@shop.example', Subject: 'I am here' })];
  await syncInboxes({ userId: user.id });
  assert.equal(await one('SELECT email FROM bounces WHERE user_id = ?', user.id) || null, null, 'a letter from it shows it exists');
});

test('a mailbox that can’t sign in is noticed, keeps its emails, and goes on once it works', async () => {
  const user = await person();
  const box = await mailbox(user.id);
  await db.prepare('UPDATE accounts SET checked_at = ? WHERE id <> ?').run(new Date().toISOString(), box);
  const { id } = await campaign(user.id, box, 'wait@shop.example');
  const problem = async () => (await homeData(db, user.id)).senders[0].problem;

  gmail.fails = 'connect ETIMEDOUT 1.2.3.4:443';
  await checkDueMailboxes(db);
  assert.equal(await problem(), null, 'one failed connection says nothing');
  assert.equal((await checkDueMailboxes(db)).checked, 0, 'not again right away');
  await checkDueMailboxes(db, Date.now() + HOUR);
  assert.equal(await problem(), 'connection');

  gmail.fails = 'invalid_grant';
  await checkMailbox(db, await one('SELECT * FROM accounts WHERE id = ?', box));
  assert.equal(await problem(), 'signin');
  const before = gmail.sent.length;
  await processNextItem({ userId: user.id });
  assert.equal(gmail.sent.length, before);
  assert.equal((await one('SELECT status FROM queue WHERE id = ?', id)).status, 'pending', 'it waits, it does not fail');

  gmail.fails = null;
  assert.equal((await call(user, 'POST', `/api/accounts/${box}/check`)).body.problem, null);
  await processNextItem({ userId: user.id });
  assert.equal((await one('SELECT status FROM queue WHERE id = ?', id)).status, 'sent');
});

test('the check notices when the chosen address is gone from Gmail', async () => {
  const user = await person();
  const box = await mailbox(user.id, { aliases: JSON.stringify([{ email: 'old@brand.example' }]), send_as: 'old@brand.example' });
  gmail.sendAs = VERIFIED;
  await checkMailbox(db, await one('SELECT * FROM accounts WHERE id = ?', box));
  const row = (await call(user, 'GET', '/api/accounts')).body[0];
  assert.equal(row.check_problem, 'alias');
  assert.equal(row.send_as, row.email, 'it goes out from the mailbox itself, as Gmail would do');
  await call(user, 'PUT', `/api/accounts/${box}/addresses`, { send_as: 'sales@brand.example' });
  assert.equal((await call(user, 'GET', '/api/accounts')).body[0].check_problem, null);
});
