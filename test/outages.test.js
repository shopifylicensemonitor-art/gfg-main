/**
 * What happens to emails when something is out of reach (scheduler.js): one
 * that went out is never sent again, and one that couldn't leave waits until
 * the connection is back. Emails go to a pretend mail server on this computer.
 */
process.env.USE_SQLITE = 'true';
process.env.DATABASE_URL = '';
process.env.ENABLE_SCHEDULER = 'false';
process.env.JWT_SECRET = 'outages-test-secret';

const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const express = require('express');
const { getDb } = require('../db');
const { runTick, processNextItem, recoverStuckSends } = require('../scheduler');
const pretendMailServer = require('./helpers/pretendMailServer');

const MIN = 60 * 1000;
let db;
let mail;
let next = 1;

async function insert(table, row) {
  const cols = Object.keys(row);
  const r = await db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...Object.values(row));
  return Number(r.lastInsertRowid);
}

/** A customer with one mailbox, one campaign and one email that is due. */
async function emailDue({ port = mail.port } = {}) {
  const userId = await insert('users', { email: `customer${next++}@example.com`, name: 'Customer', role: 'user' });
  const mailboxId = await insert('accounts', {
    email: `box${next++}@sender.example`, type: 'smtp', status: 'active', daily_sent: 0, daily_limit: 50, ramp_enabled: 0,
    smtp_host: '127.0.0.1', smtp_port: port, smtp_secure: 0, smtp_user: 'test', smtp_pass: 'test', user_id: userId,
    min_gap_seconds: 0, max_gap_seconds: 0,
  });
  const campaignId = await insert('campaigns', {
    name: 'Campaign', subject: 'Hello', body_html: '<p>Hello</p>', contact_list: 'leads', status: 'sending',
    start_time: '00:00', end_time: '23:59', user_id: userId,
  });
  const lead = `lead${next++}@lead.example`;
  const id = await insert('queue', {
    campaign_id: campaignId, account_id: mailboxId, recipient_email: lead, status: 'pending',
    scheduled_at: new Date(Date.now() - MIN).toISOString(), retry_count: 0, user_id: userId,
  });
  return { id, userId, campaignId, lead };
}

const email = (id) => db.prepare('SELECT * FROM queue WHERE id = ?').get(id);
const campaign = (id) => db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id);
const makeDue = (id) => db.prepare('UPDATE queue SET scheduled_at = ? WHERE id = ?').run(new Date(Date.now() - MIN).toISOString(), id);
const breakSaving = () => db.exec("CREATE TRIGGER outage BEFORE UPDATE OF sent_count ON campaigns BEGIN SELECT RAISE(ABORT, 'the database went away'); END");
const mendSaving = () => db.exec('DROP TRIGGER IF EXISTS outage');

/** A port where nothing answers. */
async function closedPort() {
  const server = net.createServer();
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address();
  await new Promise((ok) => server.close(ok));
  return port;
}

test.before(async () => {
  db = await getDb();
  mail = await pretendMailServer();
});

test.beforeEach(async () => {
  await mendSaving();
  await db.prepare('DELETE FROM queue').run();
  await db.prepare('DELETE FROM logs').run();
  mail.received.length = 0;
});

test.after(() => mail && mail.close());

test('an email that went out is recorded once a long database outage is over, and not sent again', async (t) => {
  const e = await emailDue();
  await breakSaving();
  t.after(mendSaving);
  await processNextItem();
  assert.deepEqual(mail.received, [e.lead]);
  assert.equal((await email(e.id)).status, 'sending', 'it can’t be recorded yet');

  await mendSaving();
  await runTick({ checkInbox: false, now: Date.now() + 16 * MIN });
  assert.deepEqual(mail.received, [e.lead], 'sent once');
  assert.equal((await email(e.id)).status, 'sent');
  const c = await campaign(e.campaignId);
  assert.deepEqual([c.status, Number(c.sent_count), Number(c.failed_count)], ['completed', 1, 0]);
});

test('an email that may have gone out before the app stopped is not sent again, and says why', async () => {
  const e = await emailDue();
  // The app stops while the mail server is accepting the email.
  let during;
  mail.beforeAccept = async () => { during = await email(e.id); };
  await processNextItem();
  mail.beforeAccept = null;
  assert.ok(during.sent_message_id, 'it was marked before it left');
  await db.prepare("UPDATE queue SET status = 'sending', sent_at = NULL, sent_message_id = ?, claimed_at = ? WHERE id = ?").run(during.sent_message_id, during.claimed_at, e.id);
  await db.prepare("UPDATE campaigns SET status = 'sending', sent_count = 0 WHERE id = ?").run(e.campaignId);

  await recoverStuckSends(db, Date.now() + 5 * MIN);
  assert.equal((await email(e.id)).status, 'sending', 'another worker may still be busy with it');
  await recoverStuckSends(db, Date.now() + 16 * MIN);
  await processNextItem();
  assert.deepEqual(mail.received, [e.lead], 'sent once');
  const after = await email(e.id);
  assert.equal(after.status, 'failed');
  assert.match(after.error, /may have gone out/);
  const c = await campaign(e.campaignId);
  assert.deepEqual([c.status, Number(c.failed_count)], ['completed', 1]);
});

test('Retry failed leaves out an email that may have gone out', async (t) => {
  const e = await emailDue();
  const real = await insert('queue', { campaign_id: e.campaignId, account_id: (await email(e.id)).account_id, recipient_email: 'other@lead.example', status: 'failed', error: 'Mailbox full', user_id: e.userId });
  await db.prepare("UPDATE queue SET status = 'failed', error = 'It may have gone out', sent_message_id = '<a@b>' WHERE id = ?").run(e.id);
  await db.prepare('UPDATE campaigns SET failed_count = 2 WHERE id = ?').run(e.campaignId);

  const app = express();
  app.use(express.json(), (req, _res, go) => { req.user = { id: e.userId, uid: e.userId, role: 'user' }; go(); }, require('../routes/campaigns'));
  const server = app.listen(0);
  t.after(() => server.close());
  const retry = () => fetch(`http://127.0.0.1:${server.address().port}/${e.campaignId}/retry-all`, { method: 'POST' });

  const res = await retry();
  assert.equal(res.status, 200);
  assert.equal((await res.json()).requeued, 1);
  assert.deepEqual(mail.received, ['other@lead.example']);
  assert.deepEqual([(await email(e.id)).status, (await email(real)).status], ['failed', 'sent']);
  assert.equal(Number((await campaign(e.campaignId)).failed_count), 1, 'the one left out still counts');

  const again = await retry();
  assert.equal(again.status, 400);
  assert.match((await again.json()).error, /may have gone out/);
});

test('emails wait out an outage of many hours without using up their tries', async () => {
  const e = await emailDue({ port: await closedPort() });
  for (let i = 0; i < 20; i += 1) {
    await makeDue(e.id);
    await processNextItem();
  }
  const waiting = await email(e.id);
  assert.deepEqual([waiting.status, waiting.retry_count, waiting.sent_message_id], ['pending', 0, null]);
  const wait = Date.parse(waiting.scheduled_at) - Date.now();
  assert.ok(wait > 25 * MIN && wait <= 30 * MIN, 'then every half hour');

  // The connection is back.
  const works = { email: 'back@sender.example', type: 'smtp', status: 'active', daily_limit: 50, ramp_enabled: 0, min_gap_seconds: 0, max_gap_seconds: 0, smtp_host: '127.0.0.1', smtp_port: mail.port, smtp_secure: 0, smtp_user: 'test', smtp_pass: 'test', user_id: e.userId };
  await db.prepare('UPDATE queue SET account_id = ? WHERE id = ?').run(await insert('accounts', works), e.id);
  await makeDue(e.id);
  await processNextItem();
  assert.deepEqual(mail.received, [e.lead]);
  assert.equal((await email(e.id)).status, 'sent');
});

test('a server that can’t be reached for days makes the email fail in the end', async () => {
  const e = await emailDue({ port: await closedPort() });
  for (let i = 0; i < 100; i += 1) await insert('logs', { queue_id: e.id, campaign_id: e.campaignId, status: 'retry', message: 'x', recipient_email: e.lead, user_id: e.userId });
  await db.prepare('UPDATE queue SET retry_count = 3 WHERE id = ?').run(e.id);
  await processNextItem();
  assert.equal((await email(e.id)).status, 'failed');
});

test('an email the mail server refuses still gets three more tries, then fails', async (t) => {
  const busy = net.createServer((socket) => { socket.on('error', () => {}); socket.end('421 4.3.2 Too busy\r\n'); });
  await new Promise((ok) => busy.listen(0, '127.0.0.1', ok));
  t.after(() => busy.close());
  const e = await emailDue({ port: busy.address().port });
  for (let i = 1; i <= 3; i += 1) {
    await makeDue(e.id);
    await processNextItem();
    const q = await email(e.id);
    assert.deepEqual([q.status, q.retry_count, q.sent_message_id], ['pending', i, null]);
  }
  await makeDue(e.id);
  await processNextItem();
  assert.deepEqual([(await email(e.id)).status, (await email(e.id)).sent_message_id], ['failed', null]);
});
