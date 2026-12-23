/**
 * Which emails go out in one run of the worker (scheduler.js): emails that
 * can't go out now wait without holding up anyone else, every mailbox gets its
 * turn, the daily count only counts emails that went out, and none goes out
 * twice. Emails go to a pretend mail server on this computer.
 */
process.env.USE_SQLITE = 'true';
process.env.DATABASE_URL = '';
process.env.ENABLE_SCHEDULER = 'false';
process.env.JWT_SECRET = 'sending-order-test-secret';
delete process.env.SCHEDULER_BATCH_SIZE; // 10 emails a run, as on the live site

const test = require('node:test');
const assert = require('node:assert/strict');
const { getDb } = require('../db');
const { processNextItem, completeCampaignIfNoActiveQueue } = require('../scheduler');
const pretendMailServer = require('./helpers/pretendMailServer');

const MIN = 60 * 1000;
const ago = (minutes) => new Date(Date.now() - minutes * MIN).toISOString();

let db;
let mail;
let next = 1;

async function insert(table, row) {
  const cols = Object.keys(row);
  const r = await db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...Object.values(row));
  return Number(r.lastInsertRowid);
}

const makeCustomer = (extra = {}) => insert('users', { email: `customer${next++}@example.com`, name: 'Customer', role: 'user', ...extra });

const makeMailbox = (userId, extra = {}) => insert('accounts', {
  email: `box${next++}@sender.example`, type: 'smtp', status: 'active', daily_sent: 0, daily_limit: 50, ramp_enabled: 0,
  smtp_host: '127.0.0.1', smtp_port: mail.port, smtp_secure: 0, smtp_user: 'test', smtp_pass: 'test', user_id: userId, ...extra,
});

const makeCampaign = (userId, extra = {}) => insert('campaigns', {
  name: `Campaign ${next++}`, subject: 'Hello', body_html: '<p>Hello</p>', contact_list: 'leads', status: 'sending',
  start_time: '00:00', end_time: '23:59', user_id: userId, ...extra,
});

async function queueEmails(userId, campaignId, mailboxId, { count = 1, due = 60, to = 'lead', retries = 0 } = {}) {
  for (let i = 0; i < count; i += 1) {
    await insert('queue', {
      campaign_id: campaignId, account_id: mailboxId, recipient_email: `${to}${next++}@lead.example`,
      status: 'pending', scheduled_at: ago(due), retry_count: retries, user_id: userId,
    });
  }
}

/** A customer with one mailbox, one campaign and emails that are due. */
async function customerWith({ emails = {}, mailbox = {}, campaign = {}, user = {} } = {}) {
  const id = await makeCustomer(user);
  const mailboxId = await makeMailbox(id, mailbox);
  const campaignId = await makeCampaign(id, campaign);
  await queueEmails(id, campaignId, mailboxId, emails);
  return { id, mailboxId, campaignId };
}

/** How a campaign's emails stand, for example { pending: 11, sent: 1 }. */
async function emailsOf(campaignId) {
  const rows = await db.prepare('SELECT status, COUNT(*) AS n FROM queue WHERE campaign_id = ? GROUP BY status').all(campaignId);
  return Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
}

const mailboxRow = (id) => db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
const setMailbox = (id, column, value) => db.prepare(`UPDATE accounts SET ${column} = ? WHERE id = ?`).run(value, id);
const dueTimes = async (campaignId) => (await db.prepare('SELECT scheduled_at FROM queue WHERE campaign_id = ? ORDER BY id').all(campaignId)).map((r) => r.scheduled_at);

/** Sending hours that don't include now. */
function closedHours() {
  const at = (h) => `${String((new Date().getHours() + h) % 24).padStart(2, '0')}:00`;
  return { start_time: at(2), end_time: at(3) };
}

test.before(async () => {
  db = await getDb();
  mail = await pretendMailServer();
});

test.beforeEach(async () => {
  await db.prepare('DELETE FROM queue').run();
  await db.prepare('DELETE FROM logs').run();
  mail.received.length = 0;
});

test.after(() => mail && mail.close());

test('emails outside their sending hours wait and hold up nobody', async () => {
  const night = await customerWith({ campaign: closedHours(), emails: { count: 12, due: 120 } });
  const alsoOpen = await makeCampaign(night.id);
  await queueEmails(night.id, alsoOpen, night.mailboxId);
  const day = await customerWith();

  const r = await processNextItem();
  assert.deepEqual(await emailsOf(day.campaignId), { sent: 1 }, "another customer's email goes out");
  assert.deepEqual(await emailsOf(alsoOpen), { sent: 1 }, "the same mailbox's other campaign goes out");
  assert.deepEqual(await emailsOf(night.campaignId), { pending: 12 });
  assert.deepEqual([r.sent, r.failed], [2, 0]);
});

test('a paused mailbox’s emails wait, hold up nobody, and go out once it is resumed', async () => {
  const paused = await customerWith({ mailbox: { status: 'paused' }, emails: { count: 12, due: 120 } });
  const other = await customerWith();

  await processNextItem();
  assert.deepEqual(await emailsOf(other.campaignId), { sent: 1 });
  assert.deepEqual(await emailsOf(paused.campaignId), { pending: 12 }, 'nothing is lost');
  const campaign = await db.prepare('SELECT status, failed_count FROM campaigns WHERE id = ?').get(paused.campaignId);
  assert.deepEqual([campaign.status, Number(campaign.failed_count)], ['sending', 0]);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM logs WHERE status = 'failed'").get()).n, 0);

  await setMailbox(paused.mailboxId, 'status', 'active');
  await processNextItem();
  assert.deepEqual(await emailsOf(paused.campaignId), { pending: 11, sent: 1 });
});

test('a mailbox at its daily limit keeps its emails for the next day and holds up nobody', async () => {
  const full = await customerWith({ mailbox: { daily_limit: 5, daily_sent: 5 }, emails: { count: 12, due: 120 } });
  const before = await dueTimes(full.campaignId);
  const other = await customerWith();

  await processNextItem();
  assert.deepEqual(await emailsOf(other.campaignId), { sent: 1 });
  assert.deepEqual(await emailsOf(full.campaignId), { pending: 12 });
  assert.deepEqual(await dueTimes(full.campaignId), before, 'they keep their place');

  await setMailbox(full.mailboxId, 'daily_sent', 0); // a new day
  await processNextItem();
  assert.deepEqual(await emailsOf(full.campaignId), { pending: 11, sent: 1 });
});

test('a customer at the plan’s daily limit keeps their emails and holds up nobody', async () => {
  const full = await customerWith({ user: { max_daily_sends: 3 }, mailbox: { daily_sent: 3 }, emails: { count: 12, due: 120 } });
  const before = await dueTimes(full.campaignId);
  const other = await customerWith();

  await processNextItem();
  assert.deepEqual(await emailsOf(other.campaignId), { sent: 1 });
  assert.deepEqual(await emailsOf(full.campaignId), { pending: 12 });
  assert.deepEqual(await dueTimes(full.campaignId), before);
});

test('emails of a removed mailbox fail with the reason and hold up nobody', async () => {
  const removed = await customerWith({ emails: { count: 12, due: 120 } });
  await db.prepare('DELETE FROM accounts WHERE id = ?').run(removed.mailboxId);
  const other = await customerWith();

  await processNextItem();
  assert.deepEqual(await emailsOf(other.campaignId), { sent: 1 });
  await processNextItem();
  assert.deepEqual(await emailsOf(removed.campaignId), { failed: 12 });
  const reasons = await db.prepare("SELECT DISTINCT message FROM logs WHERE campaign_id = ? AND status = 'failed'").all(removed.campaignId);
  assert.deepEqual(reasons.map((x) => x.message), ['The mailbox was removed']);
  const campaign = await db.prepare('SELECT status, failed_count FROM campaigns WHERE id = ?').get(removed.campaignId);
  assert.deepEqual([campaign.status, Number(campaign.failed_count)], ['completed', 12]);
});

test('every mailbox gets its turn, however long someone else’s queue is', async () => {
  const long = await customerWith({ emails: { count: 20, due: 300 } });
  const second = await customerWith({ emails: { count: 5, due: 30 } });
  const third = await customerWith({ emails: { count: 5, due: 10 } });

  const r = await processNextItem();
  assert.equal(r.sent, 3);
  assert.deepEqual(await emailsOf(long.campaignId), { pending: 19, sent: 1 });
  assert.deepEqual(await emailsOf(second.campaignId), { pending: 4, sent: 1 });
  assert.deepEqual(await emailsOf(third.campaignId), { pending: 4, sent: 1 });
});

test('the mailbox that has been free longest goes first', async () => {
  const justSent = await customerWith({ mailbox: { next_send_at: ago(1) }, emails: { due: 500 } });
  const waitedLong = await customerWith({ mailbox: { next_send_at: ago(90) }, emails: { due: 5 } });
  process.env.SCHEDULER_BATCH_SIZE = '1';
  try {
    await processNextItem();
  } finally {
    delete process.env.SCHEDULER_BATCH_SIZE;
  }
  assert.deepEqual(await emailsOf(waitedLong.campaignId), { sent: 1 });
  assert.deepEqual(await emailsOf(justSent.campaignId), { pending: 1 });
});

test('an email that fails does not change the mailbox’s daily count', async () => {
  const tryAgain = await customerWith({ mailbox: { daily_sent: 5 }, emails: { to: 'nobody' } });
  await processNextItem();
  assert.deepEqual(await emailsOf(tryAgain.campaignId), { pending: 1 }, 'it is tried again later');
  assert.equal((await mailboxRow(tryAgain.mailboxId)).daily_sent, 5);

  const forGood = await customerWith({ mailbox: { daily_sent: 5 }, emails: { to: 'nobody', retries: 3 } });
  await processNextItem();
  assert.deepEqual(await emailsOf(forGood.campaignId), { failed: 1 });
  assert.equal((await mailboxRow(forGood.mailboxId)).daily_sent, 5);
});

test('an email that went out is never sent again, even if the database drops out right after', async (t) => {
  const c = await customerWith();
  const { recipient_email: lead } = await db.prepare('SELECT recipient_email FROM queue WHERE campaign_id = ?').get(c.campaignId);
  await insert('campaign_recipients', { campaign_id: c.campaignId, recipient_email: lead });
  await insert('campaign_steps', { campaign_id: c.campaignId, step_number: 2, subject: '', body_html: '<p>Any thoughts?</p>', delay_seconds: 3600 });

  await db.exec("CREATE TRIGGER outage BEFORE UPDATE OF sent_count ON campaigns BEGIN SELECT RAISE(ABORT, 'the database went away'); END");
  const recover = () => db.exec('DROP TRIGGER IF EXISTS outage');
  setTimeout(recover, 300);
  t.after(recover);
  const r = await processNextItem();

  assert.deepEqual([r.sent, r.failed, r.error], [1, 0, null]);
  assert.deepEqual(mail.received, [lead]);
  assert.equal((await mailboxRow(c.mailboxId)).daily_sent, 1);
  const rows = await db.prepare('SELECT recipient_email, status, step_number FROM queue WHERE campaign_id = ? ORDER BY id').all(c.campaignId);
  assert.deepEqual(rows.map((q) => [q.recipient_email, q.status, q.step_number]), [[lead, 'sent', 1], [lead, 'pending', 2]], 'and the follow-up is not lost');
  assert.equal((await db.prepare('SELECT status FROM campaigns WHERE id = ?').get(c.campaignId)).status, 'sending');
});

test('a campaign with nothing left to send is finished, on Postgres too', async () => {
  const c = await customerWith({ emails: { count: 0 } });
  // Postgres answers with names in lower case and counts as text.
  const likePostgres = {
    prepare: (sql) => ({
      ...db.prepare(sql),
      get: async (...p) => Object.fromEntries(Object.entries(await db.prepare(sql).get(...p)).map(([k, v]) => [k.toLowerCase(), String(v)])),
    }),
  };
  await completeCampaignIfNoActiveQueue(likePostgres, c.campaignId);
  assert.equal((await db.prepare('SELECT status FROM campaigns WHERE id = ?').get(c.campaignId)).status, 'completed');
});

test('transactions started at the same moment take turns, and one that fails stops nobody', async () => {
  const id = await makeCustomer();
  const rename = db.transaction(async (tx, name, broken) => {
    await tx.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, id);
    if (broken) throw new Error('broken on purpose');
    return (await tx.prepare('SELECT name FROM users WHERE id = ?').get(id)).name;
  });

  const [first, second, third] = await Promise.allSettled([rename('First'), rename('Second', true), rename('Third')]);
  assert.equal(first.value, 'First');
  assert.equal(second.reason.message, 'broken on purpose');
  assert.equal(third.value, 'Third');
  assert.equal((await db.prepare('SELECT name FROM users WHERE id = ?').get(id)).name, 'Third');
});

test('two workers at once still send one email per mailbox', async () => {
  const c = await customerWith();
  const second = await makeCampaign(c.id);
  await queueEmails(c.id, second, c.mailboxId);

  const runs = await Promise.all([processNextItem({ campaignId: c.campaignId }), processNextItem({ campaignId: second })]);
  assert.equal(runs[0].sent + runs[1].sent, 1);
  assert.equal(mail.received.length, 1);
  assert.equal((await mailboxRow(c.mailboxId)).daily_sent, 1);
});

test('a mailbox without a pause between emails sends up to its limit, and keeps the rest', async () => {
  const c = await customerWith({ mailbox: { daily_limit: 5, min_gap_seconds: 0, max_gap_seconds: 0 }, emails: { count: 8 } });
  const before = await dueTimes(c.campaignId);

  const r = await processNextItem();
  assert.equal(r.sent, 5);
  assert.deepEqual(await emailsOf(c.campaignId), { pending: 3, sent: 5 });
  assert.equal((await mailboxRow(c.mailboxId)).daily_sent, 5);
  assert.deepEqual(await dueTimes(c.campaignId), before, 'nothing is moved to another day');
});
