/** Replies to mailboxes that aren't Gmail. The mail servers here are pretend ones on this computer. */
process.env.USE_SQLITE = 'true';
process.env.DATABASE_URL = '';
process.env.ENABLE_SCHEDULER = 'false';
process.env.JWT_SECRET = 'incoming-test-secret';
process.env.AI_ENCRYPTION_KEY = '';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.SQLITE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'peak-incoming-')), 'test.db');
const { getDb } = require('../db');
const { startSession } = require('../lib/sessions');
const { syncInboxes } = require('../routes/inbox');
const { guessHosts, findIncoming } = require('../lib/incoming');
const pretendInbox = require('./helpers/pretendInbox');
const pretendMailServer = require('./helpers/pretendMailServer');

let db; let web; let base; let next = 1;
const open = [];
const insert = async (table, row) => Number((await db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).run(...Object.values(row))).lastInsertRowid);
const one = (sql, ...p) => db.prepare(sql).get(...p);
const inbox = async (options) => { const s = await pretendInbox(options); open.push(s); return s; };
const email = (headers, text = 'Yes, tell me more') => `${Object.entries({ Date: 'Sun, 20 Dec 2026 10:00:00 +0000', ...headers }).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n${text}`;

async function person() {
  const address = `u${next++}@example.com`;
  const id = await insert('users', { email: address, name: 'U', role: 'user' });
  const { token } = await startSession(db, { id }, { headers: {} });
  return { id, token };
}
async function call(user, method, url, body) {
  const res = await fetch(base + url, { method, headers: { Authorization: `Bearer ${user.token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const mailbox = (user, server, more = {}) => insert('accounts', {
  user_id: user.id, email: `box${next++}@shop.example`, type: 'smtp', status: 'active', smtp_host: '127.0.0.1', smtp_port: 1, smtp_user: 'me', smtp_pass: 'test',
  imap_host: '127.0.0.1', imap_port: server.port, ...more,
});
/** Someone who got the first email, with a follow-up waiting. */
async function emailed(user, box, address) {
  const campaign = await insert('campaigns', { name: 'C', subject: 'Hello', body_html: 'Hi', contact_list: 'l', status: 'sending', user_id: user.id });
  const sent = `<${next++}@ours.example>`;
  const row = { campaign_id: campaign, account_id: box, recipient_email: address, user_id: user.id };
  await insert('queue', { ...row, status: 'sent', sent_message_id: sent });
  const followUp = await insert('queue', { ...row, status: 'pending', step_number: 2 });
  await insert('campaign_recipients', { campaign_id: campaign, recipient_email: address, status: 'active' });
  return { sent, waiting: async () => Boolean(await one("SELECT id FROM queue WHERE id = ? AND status = 'pending'", followUp)) };
}
const replies = (user) => db.prepare('SELECT sender_email, subject, body_text, sentiment, created_at FROM inbox_messages WHERE user_id = ? ORDER BY id').all(user.id);

test.before(async () => {
  db = await getDb();
  web = require('../app').listen(0);
  base = `http://127.0.0.1:${web.address().port}`;
});
test.after(async () => {
  await new Promise((ok) => web.close(ok));
  await Promise.all(open.map((s) => s.close()));
});

test('a reply arrives in the inbox once and stops the follow-ups; other mail is never opened', async () => {
  const user = await person();
  const server = await inbox({ folders: {
    INBOX: [
      { uid: 4, text: email({ From: 'Bank <private@bank.example>', To: 'me@shop.example', Subject: 'Your statement', 'Message-ID': '<b@bank>' }, 'secret balance') },
      { uid: 5, text: email({ From: 'Ada <ada@lead.example>', To: 'me@shop.example', Subject: 'Re: Hello', 'Message-ID': '<a@lead>', 'Content-Type': 'text/plain; charset=utf-8', 'Content-Transfer-Encoding': 'base64' }, Buffer.from('Oui, ça m’intéresse. Tell me more').toString('base64')) },
    ],
    Spam: [],
  } });
  const ada = await emailed(user, await mailbox(user, server), 'ada@lead.example');

  const result = await syncInboxes({ userId: user.id });
  assert.equal(result.success, true, result.message);
  assert.deepEqual([result.newMessages, result.skippedUnknown], [1, 1]);
  assert.deepEqual(await replies(user), [{ sender_email: 'ada@lead.example', subject: 'Re: Hello', body_text: 'Oui, ça m’intéresse. Tell me more', sentiment: 'hot_lead', created_at: '2026-12-20 10:00:00Z' }]);
  assert.equal(await ada.waiting(), false, 'no follow-up after an answer');

  const opened = server.commands.filter((c) => /BODY\.PEEK\[(TEXT|\d)/i.test(c));
  assert.ok(opened.length > 0 && opened.every((c) => / FETCH 5 /.test(c)), 'only Ada’s email was opened');
  assert.ok(!server.commands.some((c) => / (SELECT|STORE|COPY|MOVE|EXPUNGE|APPEND) |BODY\[/i.test(c)), 'nothing in the mailbox changes');

  server.commands.length = 0;
  server.folders.INBOX.push({ uid: 6, text: email({ From: 'ada@lead.example', Subject: 'Also', 'Message-ID': '<a2@lead>' }, 'One more thing') });
  assert.equal((await syncInboxes({ userId: user.id })).newMessages, 1);
  assert.ok(!server.commands.some((c) => /FETCH [\d,:]*\b[45]\b/.test(c)), 'what was read before is left alone');
  assert.equal((await syncInboxes({ userId: user.id })).newMessages, 0);
});

test('an answer from another address, in the spam folder, still counts', async () => {
  const user = await person();
  const server = await inbox({ folders: { INBOX: [], Spam: [] } });
  const boss = await emailed(user, await mailbox(user, server), 'info@lead.example');
  server.folders.Spam.push({ uid: 1, text: email({ From: 'boss@home.example', Subject: 'Re: Hello', 'Message-ID': '<x@home>', 'In-Reply-To': boss.sent }) });
  assert.equal((await syncInboxes({ userId: user.id })).newMessages, 1);
  assert.equal(await boss.waiting(), false);
});

test('an out-of-office note doesn’t stop follow-ups, and a bounce marks the address', async () => {
  const user = await person();
  const server = await inbox();
  const box = await mailbox(user, server);
  const away = await emailed(user, box, 'away@lead.example');
  const gone = await emailed(user, box, 'gone@lead.example');
  const report = ['', '--b', 'Content-Type: text/plain', '', 'It did not arrive', '--b', 'Content-Type: message/delivery-status', '', 'Reporting-MTA: dns; x', '', 'Final-Recipient: rfc822; gone@lead.example', 'Action: failed', 'Status: 5.1.1', '--b--', ''].join('\r\n');
  server.folders.INBOX.push(
    { uid: 1, text: email({ From: 'away@lead.example', Subject: 'Out of office', 'Message-ID': '<o@lead>', 'Auto-Submitted': 'auto-replied' }, 'Back on Monday') },
    { uid: 2, text: email({ From: 'Mail <mailer-daemon@mx.example>', Subject: 'Failed', 'Message-ID': '<d@mx>', 'In-Reply-To': gone.sent, 'Content-Type': 'multipart/report; boundary="b"' }, report) },
  );
  await syncInboxes({ userId: user.id });
  assert.equal(await away.waiting(), true);
  assert.equal(await gone.waiting(), false);
  assert.deepEqual((await db.prepare('SELECT email FROM bounces WHERE user_id = ?').all(user.id)).map((b) => b.email), ['gone@lead.example']);
});

test('a refused password is shown, and not tried again every five minutes', async () => {
  const user = await person();
  const server = await inbox({ password: 'new' });
  const box = await mailbox(user, server);
  const result = await syncInboxes({ userId: user.id });
  assert.match(result.message, /refused the username or password/);
  assert.equal((await one('SELECT imap_problem FROM accounts WHERE id = ?', box)).imap_problem, 'signin');

  server.commands.length = 0;
  await syncInboxes();
  assert.equal(server.commands.length, 0, 'the regular check waits');

  const saved = await call(user, 'PUT', `/api/accounts/${box}/incoming`, { host: '127.0.0.1', port: server.port, pass: 'new' });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.match((await one('SELECT imap_pass FROM accounts WHERE id = ?', box)).imap_pass, /^ENC:/);
  assert.equal((await syncInboxes({ userId: user.id })).success, true);
  const [listed] = (await call(user, 'GET', '/api/accounts')).body;
  assert.equal(listed.receives, true);
  assert.ok(!('imap_pass' in listed) && !('smtp_pass' in listed));
});

test('a server that doesn’t answer isn’t saved, and someone else’s mailbox can’t be changed', async () => {
  const user = await person();
  const server = await inbox();
  const box = await mailbox(user, server);
  const { port } = server;
  await server.close();
  const res = await call(user, 'PUT', `/api/accounts/${box}/incoming`, { host: '127.0.0.1', port });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /didn’t answer/);
  assert.equal((await call(await person(), 'PUT', `/api/accounts/${box}/incoming`, { host: '' })).status, 404);
  assert.equal((await call(user, 'PUT', `/api/accounts/${box}/incoming`, { host: '' })).status, 200);
  assert.equal((await call(user, 'GET', '/api/accounts')).body[0].receives, false);
});

test('one mailbox that hangs doesn’t hold up the others', async () => {
  const user = await person();
  const good = await inbox();
  const silent = await new Promise((ok) => { const s = require('node:net').createServer((c) => c.on('error', () => {})); s.listen(0, '127.0.0.1', () => ok(s)); });
  const lead = await emailed(user, await mailbox(user, good), 'eve@lead.example');
  await mailbox(user, { port: silent.address().port });
  good.folders.INBOX.push({ uid: 1, text: email({ From: 'eve@lead.example', Subject: 'Hi', 'Message-ID': '<e@lead>' }) });
  const started = Date.now();
  const result = await syncInboxes({ userId: user.id });
  assert.ok(Date.now() - started < 13000);
  assert.deepEqual([result.newMessages, result.failures.length], [1, 1]);
  assert.equal(await lead.waiting(), false);
  silent.close();
});

test('the incoming server is found from the outgoing one', async () => {
  assert.equal(guessHosts('smtp.zoho.com')[0], 'imap.zoho.com');
  assert.equal(guessHosts('smtppro.zoho.com')[0], 'imappro.zoho.com');
  assert.equal(guessHosts('smtp.mail.yahoo.com')[0], 'imap.mail.yahoo.com');
  assert.equal(guessHosts('mail.shop.example')[0], 'mail.shop.example');
  assert.deepEqual(guessHosts('smtp.office365.com'), ['outlook.office365.com']);
  assert.deepEqual(guessHosts('email-smtp.us-east-1.amazonaws.com'), [], 'a service that only sends has no inbox');
  const only = (wanted) => async ({ host }) => { if (host !== wanted) throw new Error('no'); };
  assert.deepEqual(await findIncoming('smtp.shop.example', {}, only('mail.shop.example')), { host: 'mail.shop.example', port: 993 });
  assert.equal(await findIncoming('smtp.shop.example', {}, only('none')), null);
});

test('a new mailbox still connects for sending when no incoming server is found', async () => {
  const user = await person();
  const mail = await pretendMailServer();
  open.push(mail);
  const res = await call(user, 'POST', '/api/accounts/smtp', { email: 'new@shop.example', smtp_host: '127.0.0.1', smtp_port: mail.port, smtp_user: 'me', smtp_pass: 'x' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.replies, false);
  assert.equal((await call(user, 'GET', '/api/accounts')).body[0].receives, false);
});
