/**
 * Home screen data (lib/dashboard.js): sends per day in the account's time
 * zone, mailbox problems, campaigns that stopped moving, latest sends and the
 * first-run checklist. Runs the real app on a temporary SQLite database.
 */
process.env.USE_SQLITE = 'true';
process.env.DATABASE_URL = '';
process.env.ENABLE_SCHEDULER = 'false';
process.env.JWT_SECRET = 'dashboard-test-secret';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getDb } = require('../db');
const { startSession } = require('../lib/sessions');
const { recentDays, validZone, sendsPerDay, mailboxProblem, mailboxes, stuckCampaigns } = require('../lib/dashboard');

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const sql = (ms) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19);

let db;
let server;
let base;
let next = 1;

async function makeUser() {
  const email = `home${next++}@example.com`;
  await db.prepare("INSERT INTO users (email, name, role) VALUES (?, 'Home', 'user')").run(email);
  const user = await db.prepare('SELECT id, email FROM users WHERE email = ?').get(email);
  const { token } = await startSession(db, user, { headers: {} });
  return { ...user, token };
}

async function makeMailbox(user, extra = {}) {
  const row = { email: `box${next++}@example.com`, type: 'smtp', status: 'active', daily_sent: 0, daily_limit: 100, ramp_enabled: 0, next_send_at: null, refresh_token: null, ...extra };
  await db.prepare('INSERT INTO accounts (email, type, status, daily_sent, daily_limit, ramp_enabled, next_send_at, refresh_token, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(row.email, row.type, row.status, row.daily_sent, row.daily_limit, row.ramp_enabled, row.next_send_at, row.refresh_token, user.id);
  return db.prepare('SELECT * FROM accounts WHERE email = ?').get(row.email);
}

async function makeCampaign(user, extra = {}) {
  const row = { name: `Campaign ${next++}`, status: 'sending', start_time: '00:00', end_time: '23:59', total_contacts: 0, ...extra };
  await db.prepare("INSERT INTO campaigns (name, subject, contact_list, status, start_time, end_time, total_contacts, user_id) VALUES (?, 'Hi', 'leads', ?, ?, ?, ?, ?)")
    .run(row.name, row.status, row.start_time, row.end_time, row.total_contacts, user.id);
  return db.prepare('SELECT * FROM campaigns WHERE name = ?').get(row.name);
}

function queueEmail(user, campaign, mailbox, extra = {}) {
  const row = { email: `lead${next++}@example.com`, status: 'pending', scheduled_at: new Date().toISOString(), step_number: 1, ...extra };
  return db.prepare('INSERT INTO queue (campaign_id, recipient_email, account_id, status, scheduled_at, step_number, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(campaign.id, row.email, mailbox.id, row.status, row.scheduled_at, row.step_number, user.id);
}

function logSend(user, status, at, extra = {}) {
  const row = { account_id: null, campaign_id: null, recipient_email: 'lead@example.com', message: 'OK', ...extra };
  return db.prepare('INSERT INTO logs (campaign_id, account_id, recipient_email, status, message, created_at, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(row.campaign_id, row.account_id, row.recipient_email, status, row.message, sql(at), user.id);
}

async function dashboard(user, query = '') {
  const res = await fetch(`${base}/api/dashboard${query}`, { headers: { Authorization: `Bearer ${user.token}` } });
  assert.equal(res.status, 200);
  return res.json();
}

test.before(async () => {
  db = await getDb();
  const app = require('../app');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

test('days follow the time zone, also when the clocks change', () => {
  // 00:30 in New York, the night after clocks went forward: 8 March had 23 hours.
  const days = recentDays(Date.parse('2026-03-09T04:30:00Z'), 'America/New_York', 3);
  assert.deepEqual(days.map((d) => d.date), ['2026-03-07', '2026-03-08', '2026-03-09']);
  assert.deepEqual(days.map((d) => new Date(d.start).toISOString()), ['2026-03-07T05:00:00.000Z', '2026-03-08T05:00:00.000Z', '2026-03-09T04:00:00.000Z']);

  // A zone 5 h 45 ahead is already on the next day.
  const nepal = recentDays(Date.parse('2026-01-01T19:00:00Z'), 'Asia/Kathmandu', 1)[0];
  assert.equal(nepal.date, '2026-01-02');
  assert.equal(new Date(nepal.start).toISOString(), '2026-01-01T18:15:00.000Z');

  // Month and year ends.
  assert.deepEqual(recentDays(Date.parse('2026-01-01T12:00:00Z'), 'UTC', 2).map((d) => d.date), ['2025-12-31', '2026-01-01']);
  assert.equal(validZone('Africa/Lagos'), 'Africa/Lagos');
  assert.equal(validZone('Mars/Olympus'), null);
  assert.equal(validZone(undefined), null);
});

test('sends are counted on the day they happened where you are', async () => {
  const user = await makeUser();
  const other = await makeUser();
  const now = Date.parse('2026-05-10T12:00:00Z');
  await logSend(user, 'sent', Date.parse('2026-05-09T23:30:00Z')); // 00:30 on the 10th in Lagos
  await logSend(user, 'sent', Date.parse('2026-05-10T09:00:00Z'));
  await logSend(user, 'failed', Date.parse('2026-05-10T09:05:00Z'));
  await logSend(user, 'retry', Date.parse('2026-05-10T09:06:00Z')); // not final yet: not counted
  await logSend(user, 'sent', Date.parse('2026-05-04T00:00:00Z')); // the very start of the oldest day
  await logSend(user, 'sent', Date.parse('2026-05-01T10:00:00Z')); // too old
  await logSend(other, 'sent', Date.parse('2026-05-10T09:00:00Z'));

  const utc = await sendsPerDay(db, user.id, { tz: 'UTC', now });
  assert.equal(utc.length, 7);
  assert.deepEqual(utc[0], { date: '2026-05-04', sent: 1, failed: 0 });
  assert.deepEqual(utc[5], { date: '2026-05-09', sent: 1, failed: 0 });
  assert.deepEqual(utc[6], { date: '2026-05-10', sent: 1, failed: 1 });

  const lagos = await sendsPerDay(db, user.id, { tz: 'Africa/Lagos', now });
  assert.deepEqual(lagos[5], { date: '2026-05-09', sent: 0, failed: 0 });
  assert.deepEqual(lagos[6], { date: '2026-05-10', sent: 2, failed: 1 });
});

test('the saved time zone wins, then the browser one, then UTC', async () => {
  const user = await makeUser();
  assert.equal((await dashboard(user)).time_zone, 'UTC');
  assert.equal((await dashboard(user, '?tz=Asia/Tokyo')).time_zone, 'Asia/Tokyo');
  assert.equal((await dashboard(user, '?tz=nonsense')).time_zone, 'UTC');
  assert.equal((await dashboard(user, '?tz=Asia/Tokyo&tz=UTC')).time_zone, 'UTC', 'a repeated value is ignored, not an error');
  await db.prepare("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'TIME_ZONE', 'Africa/Lagos')").run(user.id);
  assert.equal((await dashboard(user, '?tz=Asia/Tokyo')).time_zone, 'Africa/Lagos');
});

test('send errors that are about the mailbox are told apart from the rest', () => {
  for (const m of [
    'Attempt 1 failed: invalid_grant. Retrying at 2026-05-10T09:05:00.000Z',
    'Account a@example.com has no refresh token. Please reconnect this account via Google OAuth.',
    'Invalid login: 535-5.7.8 Username and Password not accepted.',
    'Request had insufficient authentication scopes.',
  ]) assert.equal(mailboxProblem(m), 'signin', m);
  assert.equal(mailboxProblem('550 5.4.5 Daily user sending limit exceeded'), 'limit');
  assert.equal(mailboxProblem('User-rate limit exceeded. Retry after 2026-05-10'), 'limit');
  assert.equal(mailboxProblem('connect ECONNREFUSED 127.0.0.1:465'), 'connection');
  assert.equal(mailboxProblem('550 5.1.1 The email account that you tried to reach does not exist'), null);
  assert.equal(mailboxProblem(null), null);
});

test('a mailbox shows its problem until it sends again', async () => {
  const user = await makeUser();
  const revoked = await makeMailbox(user, { type: 'oauth', refresh_token: 'r' });
  const recovered = await makeMailbox(user, { type: 'oauth', refresh_token: 'r' });
  const old = await makeMailbox(user);
  const never = await makeMailbox(user, { type: 'oauth', refresh_token: null });
  const now = Date.now();
  await logSend(user, 'sent', now - 3 * HOUR, { account_id: revoked.id });
  await logSend(user, 'retry', now - HOUR, { account_id: revoked.id, message: 'Attempt 1 failed: invalid_grant.' });
  await logSend(user, 'failed', now - 2 * HOUR, { account_id: recovered.id, message: 'invalid_grant' });
  await logSend(user, 'sent', now - HOUR, { account_id: recovered.id });
  await logSend(user, 'failed', now - 30 * HOUR, { account_id: old.id, message: 'connect ETIMEDOUT' });

  const list = await mailboxes(db, user.id, now);
  assert.deepEqual(list.map((m) => m.problem), ['signin', null, null, 'signin']);
  assert.ok(!('refresh_token' in list[0]) && !('no_token' in list[0]), 'no secrets leave the server');
  assert.equal(never.id, list[3].id);
});

test('waiting emails are counted per mailbox, only for campaigns that are sending', async () => {
  const user = await makeUser();
  const box = await makeMailbox(user, { status: 'paused' });
  const live = await makeCampaign(user);
  const held = await makeCampaign(user, { status: 'paused' });
  await queueEmail(user, live, box);
  await queueEmail(user, live, box);
  await queueEmail(user, live, box, { status: 'sent' });
  await queueEmail(user, held, box);
  assert.equal((await mailboxes(db, user.id))[0].waiting, 2);
});

test('a campaign is stuck only when nothing normal explains the wait', async () => {
  const now = Date.now();
  const overdue = { scheduled_at: new Date(now - 45 * MIN).toISOString() };
  const isStuck = async ({ mailbox = {}, campaign = {}, email = overdue, room } = {}) => {
    const user = await makeUser();
    const box = await makeMailbox(user, mailbox);
    const c = await makeCampaign(user, campaign);
    await queueEmail(user, c, box, email);
    return (await stuckCampaigns(db, user.id, await mailboxes(db, user.id, now), { now, room })).has(c.id);
  };

  assert.equal(await isStuck(), true);
  assert.equal(await isStuck({ mailbox: { next_send_at: new Date(now - 40 * MIN).toISOString() } }), true, 'free for 40 minutes');
  assert.equal(await isStuck({ mailbox: { next_send_at: new Date(now - 2 * MIN).toISOString() } }), false, 'it sent a moment ago');
  assert.equal(await isStuck({ email: { scheduled_at: new Date(now - 5 * MIN).toISOString() } }), false, 'only just due');
  assert.equal(await isStuck({ email: { scheduled_at: new Date(now + HOUR).toISOString() } }), false, 'a follow-up for later');
  assert.equal(await isStuck({ mailbox: { daily_sent: 100 } }), false, "today's limit is used up");
  assert.equal(await isStuck({ mailbox: { status: 'paused' } }), false, 'the paused mailbox is reported instead');
  assert.equal(await isStuck({ campaign: { status: 'paused' } }), false, 'you paused it');
  assert.equal(await isStuck({ room: 0 }), false, 'the plan limit is used up');

  const at = (h) => `${String((new Date(now).getHours() + h + 24) % 24).padStart(2, '0')}:00`;
  assert.equal(await isStuck({ campaign: { start_time: at(3), end_time: at(5) } }), false, 'outside its sending hours');
  assert.equal(await isStuck({ campaign: { start_time: at(-3), end_time: at(3) } }), true, 'inside its sending hours');
});

test('a mailbox you just resumed gets time to send before its campaign counts as stuck', async () => {
  const user = await makeUser();
  const box = await makeMailbox(user, { next_send_at: new Date(Date.now() - 2 * HOUR).toISOString() });
  await queueEmail(user, await makeCampaign(user), box, { scheduled_at: new Date(Date.now() - HOUR).toISOString() });
  const press = async (button) => {
    const res = await fetch(`${base}/api/accounts/${box.id}/${button}`, { method: 'POST', headers: { Authorization: `Bearer ${user.token}` } });
    assert.equal(res.status, 200);
  };
  assert.equal((await dashboard(user)).progress[0].stuck, true);

  await press('pause');
  const paused = await dashboard(user);
  assert.deepEqual([paused.progress[0].stuck, paused.senders[0].status, paused.senders[0].waiting], [false, 'paused', 1]);
  await press('resume');
  const resumed = await dashboard(user);
  assert.deepEqual([resumed.progress[0].stuck, resumed.senders[0].status], [false, 'active']);

  // Resuming doesn't cut short the pause after an email it just sent.
  const nextTurn = new Date(Date.now() + 2 * MIN).toISOString();
  await db.prepare('UPDATE accounts SET next_send_at = ? WHERE id = ?').run(nextTurn, box.id);
  await press('resume');
  assert.equal((await dashboard(user)).senders[0].next_send_at, nextTurn);
});

test('so does a campaign you just resumed', async () => {
  const user = await makeUser();
  const box = await makeMailbox(user);
  const campaign = await makeCampaign(user, { status: 'paused' });
  const later = new Date(Date.now() + HOUR).toISOString();
  await queueEmail(user, campaign, box, { scheduled_at: new Date(Date.now() - HOUR).toISOString() });
  await queueEmail(user, campaign, box, { scheduled_at: later });

  const res = await fetch(`${base}/api/campaigns/${campaign.id}/resume`, { method: 'POST', headers: { Authorization: `Bearer ${user.token}` } });
  assert.equal(res.status, 200);
  const [progress] = (await dashboard(user)).progress;
  assert.deepEqual([progress.status, progress.waiting, progress.stuck], ['sending', 2, false]);
  const emails = await db.prepare('SELECT scheduled_at FROM queue WHERE campaign_id = ? ORDER BY id').all(campaign.id);
  assert.equal(emails[1].scheduled_at, later, 'an email for later keeps its time');
});

test('home shows progress by person, latest sends and what is left to set up', async () => {
  const user = await makeUser();
  const other = await makeUser();
  const empty = await dashboard(user);
  assert.deepEqual(empty.setup, { mailbox: false, contacts: false, campaign: false });
  assert.deepEqual([empty.senders, empty.progress, empty.latest], [[], [], []]);
  assert.equal(empty.stats.room_today, 0);
  assert.equal(empty.auto_paused, null);

  const box = await makeMailbox(user, { daily_limit: 40, daily_sent: 15 });
  await db.prepare("INSERT INTO contacts (list_name, email, user_id) VALUES ('leads', 'lead@example.com', ?)").run(user.id);
  const c = await makeCampaign(user, { total_contacts: 3 });
  await queueEmail(user, c, box, { status: 'sent' });
  await queueEmail(user, c, box, { status: 'sent' });
  await queueEmail(user, c, box, { status: 'failed' });
  await queueEmail(user, c, box, { status: 'pending', step_number: 2, scheduled_at: new Date(Date.now() + 48 * HOUR).toISOString() });
  await logSend(user, 'sent', Date.now() - 2 * HOUR, { campaign_id: c.id, account_id: box.id, recipient_email: 'one@example.com' });
  await logSend(user, 'failed', Date.now() - HOUR, { campaign_id: c.id, account_id: box.id, recipient_email: 'two@example.com', message: '550 no such user' });
  await logSend(user, 'sent', Date.now() - 5 * MIN, { account_id: box.id, recipient_email: 'quick@example.com' });

  const d = await dashboard(user);
  assert.deepEqual(d.setup, { mailbox: true, contacts: true, campaign: true });
  const p = d.progress[0];
  assert.deepEqual([p.total_contacts, p.reached, p.failed, p.followups_waiting, p.stuck], [3, 2, 1, 1, false]);
  assert.equal(d.stats.room_today, 25);
  assert.deepEqual(d.latest.map((l) => l.recipient_email), ['quick@example.com', 'two@example.com', 'one@example.com'], 'newest first, quick sends included');
  assert.equal(d.latest[1].error, 'This address doesn’t exist.');
  assert.equal(empty.last_failure, null);
  assert.equal(d.latest[2].error, null);
  assert.equal(d.latest[2].campaign_name, c.name);
  assert.match(d.latest[0].at, /^\d{4}-\d{2}-\d{2}T.*Z$/, 'a time the browser reads the same everywhere');

  await db.prepare("INSERT INTO account_events (user_id, type, detail) VALUES (?, 'sending.auto_paused', '25 of 40 emails failed in the last hour; campaigns paused')").run(user.id);
  assert.match((await dashboard(user)).auto_paused.detail, /25 of 40/);

  const theirs = await dashboard(other);
  assert.deepEqual([theirs.senders, theirs.progress, theirs.latest, theirs.auto_paused], [[], [], [], null]);
});
