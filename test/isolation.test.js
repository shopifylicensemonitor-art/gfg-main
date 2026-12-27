/**
 * Two customers on one Peak Xender: neither can see or change the other's
 * data through any route. Runs the real app on a temporary SQLite database.
 */
process.env.USE_SQLITE = 'true';
process.env.DATABASE_URL = '';
process.env.ENABLE_SCHEDULER = 'false';
process.env.JWT_SECRET = 'isolation-test-secret';
process.env.ADMIN_EMAIL = 'boss@example.com';
process.env.SIGNUP_MODE = 'open';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getDb } = require('../db');
const { startSession } = require('../lib/sessions');

let server;
let base;
const people = {};

async function makeUser(db, email, role = 'user') {
  await db.prepare('INSERT INTO users (email, name, role) VALUES (?, ?, ?) ON CONFLICT (email) DO NOTHING').run(email, email.split('@')[0], role);
  const user = await db.prepare('SELECT id, email FROM users WHERE email = ?').get(email);
  const { token } = await startSession(db, user, { headers: { 'user-agent': 'test' } });
  return { ...user, token };
}

function call(who, method, path, body) {
  return fetch(`${base}${path}`, {
    method,
    headers: { Authorization: `Bearer ${who.token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function json(res) {
  const text = await res.text();
  try { return JSON.parse(text); } catch (_) { return text; }
}

test.before(async () => {
  const db = await getDb();
  people.ann = await makeUser(db, 'ann@example.com');
  people.ben = await makeUser(db, 'ben@example.com');
  people.boss = await makeUser(db, 'boss@example.com', 'admin');

  // Ann's mailbox and an inbox reply (these normally come from Google).
  await db.prepare("INSERT INTO accounts (email, type, status, user_id) VALUES ('ann-sender@example.com', 'smtp', 'active', ?)").run(people.ann.id);
  people.ann.accountId = (await db.prepare("SELECT id FROM accounts WHERE email = 'ann-sender@example.com'").get()).id;
  await db.prepare("INSERT INTO inbox_messages (account_id, sender_email, recipient_email, subject, message_id, user_id) VALUES (?, 'lead@example.com', 'ann-sender@example.com', 'Re: hi', 'msg-ann-1', ?)")
    .run(people.ann.accountId, people.ann.id);
  people.ann.messageId = (await db.prepare("SELECT id FROM inbox_messages WHERE message_id = 'msg-ann-1'").get()).id;

  const app = require('../app');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;

  // Ann makes a contact, template and campaign through the API.
  assert.equal((await call(people.ann, 'POST', '/api/contacts', { list_name: 'ann-leads', email: 'lead@example.com' })).status, 200);
  const tpl = await json(await call(people.ann, 'POST', '/api/templates', { name: 'Ann tpl', subject: 'Hi', body_html: '<p>Hi</p>' }));
  people.ann.templateId = tpl.id;
  const camp = await json(await call(people.ann, 'POST', '/api/campaigns', { name: 'Ann campaign', subject: 'Hi', body_html: '<p>Hi</p>', contact_list: 'ann-leads' }));
  people.ann.campaignId = camp.id;
  assert.ok(people.ann.templateId && people.ann.campaignId, 'Ann created her data');
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

test('lists only show your own data', async () => {
  const { ann, ben } = people;
  const benCampaigns = await json(await call(ben, 'GET', '/api/campaigns'));
  assert.deepEqual(benCampaigns, []);
  assert.equal((await json(await call(ann, 'GET', '/api/campaigns'))).length, 1);

  assert.deepEqual(await json(await call(ben, 'GET', '/api/templates')), []);
  assert.deepEqual(await json(await call(ben, 'GET', '/api/accounts')), []);
  assert.deepEqual(await json(await call(ben, 'GET', '/api/contacts/lists')), []);
  const benInbox = await json(await call(ben, 'GET', '/api/inbox'));
  assert.equal((Array.isArray(benInbox) ? benInbox : benInbox.messages || []).length, 0);

  const contacts = await json(await call(ben, 'GET', '/api/contacts/ann-leads'));
  assert.equal((Array.isArray(contacts) ? contacts : contacts.contacts || []).length, 0, "Ben can't read Ann's list by name");

  const dash = await json(await call(ben, 'GET', '/api/dashboard'));
  assert.equal(dash.campaigns.length, 0);
  assert.equal(dash.stats.active_accounts, 0);
  const history = await json(await call(ben, 'GET', '/api/contacts/history/lead@example.com'));
  assert.equal(JSON.stringify(history).includes('Re: hi'), false, "Ben can't see Ann's thread with a lead");
});

test("you can't open, change or delete someone else's things by id", async () => {
  const { ann, ben } = people;
  const c = ann.campaignId;
  for (const [method, path, body] of [
    ...['form', 'review', 'summary', 'preview', 'activity', 'recipients', 'recipients/lead@example.com'].map((what) => ['GET', `/api/campaigns/${c}/${what}`]),
    ...['launch', 'pause', 'resume', 'duplicate', 'test', 'retry-processing', 'retry-all', 'recipients/status'].map((what) => ['POST', `/api/campaigns/${c}/${what}`, {}]),
    ['PUT', `/api/campaigns/${c}`, { name: 'hacked' }],
    ['GET', `/api/queue/${c}`],
    ['GET', `/api/queue/${c}/stats`],
    ['DELETE', `/api/campaigns/${c}`],
    ['GET', `/api/templates/${ann.templateId}`],
    ['PUT', `/api/templates/${ann.templateId}`, { name: 'x', subject: 'x' }],
    ['DELETE', `/api/templates/${ann.templateId}`],
    ['POST', `/api/accounts/${ann.accountId}/pause`, {}],
    ['POST', `/api/accounts/${ann.accountId}/test`, {}],
    ['DELETE', `/api/accounts/${ann.accountId}`],
    ['POST', `/api/inbox/${ann.messageId}/read`, {}],
    ['POST', `/api/inbox/${ann.messageId}/reply`, { body: 'hello' }],
  ]) {
    const res = await call(ben, method, path, body);
    assert.equal(res.status, 404, `${method} ${path} should be 404 for Ben, got ${res.status}`);
  }
  await call(ben, 'DELETE', '/api/contacts/ann-leads');

  // Everything of Ann's is still there and unchanged.
  const db = await getDb();
  assert.equal((await db.prepare('SELECT name FROM campaigns WHERE id = ?').get(c)).name, 'Ann campaign');
  assert.ok(await db.prepare('SELECT id FROM templates WHERE id = ?').get(ann.templateId));
  assert.equal((await db.prepare('SELECT status FROM accounts WHERE id = ?').get(ann.accountId)).status, 'active');
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM contacts WHERE list_name = 'ann-leads'").get()).n, 1);
  assert.equal((await db.prepare('SELECT is_read FROM inbox_messages WHERE id = ?').get(ann.messageId)).is_read, 0);
});

test('AI keys and rules are per account', async () => {
  const { ann, ben } = people;
  await call(ann, 'POST', '/api/ai/rules', { rules: { tone: 'Ann tone' } });
  const benRules = await json(await call(ben, 'GET', '/api/ai/rules'));
  assert.equal(JSON.stringify(benRules).includes('Ann tone'), false);
  const bad = await call(ben, 'POST', '/api/ai/config', { provider: 'custom', apiKey: 'k', model: 'm', baseUrl: 'http://169.254.169.254/latest' });
  assert.equal(bad.status, 422, 'customers cannot point the AI at private addresses');
  assert.equal(JSON.stringify(await json(await call(ben, 'GET', '/api/ai/config'))).includes('169.254'), false, 'and nothing is saved');
});

test('only platform admins change platform settings or open the admin area', async () => {
  const { ben, boss } = people;
  assert.equal((await call(ben, 'POST', '/api/auth/settings', { ADMIN_EMAIL: 'ben@example.com' })).status, 403);
  assert.equal((await call(ben, 'POST', '/api/auth/settings', { DAILY_LIMIT_DEFAULT: '100' })).status, 200);
  const benSettings = await json(await call(ben, 'GET', '/api/auth/settings'));
  assert.equal(benSettings.ADMIN_EMAIL, undefined);
  assert.equal(benSettings.DAILY_LIMIT_DEFAULT, '100');

  assert.equal((await call(ben, 'GET', '/api/admin/users')).status, 403);
  const users = await json(await call(boss, 'GET', '/api/admin/users'));
  assert.ok(users.length >= 3);
  assert.equal(JSON.stringify(users).includes('lead@example.com'), false, "admins see usage, not customers' contacts");
});

test('signing out stops the token at once; suspension locks the account', async () => {
  const db = await getDb();
  const temp = await makeUser(db, 'temp@example.com');
  assert.equal((await call(temp, 'GET', '/api/me')).status, 200);
  assert.equal((await call(temp, 'POST', '/api/auth/logout')).status, 200);
  assert.equal((await call(temp, 'GET', '/api/me')).status, 401);

  const sus = await makeUser(db, 'sus@example.com');
  assert.equal((await call(people.boss, 'POST', `/api/admin/users/${sus.id}/suspend`, { reason: 'spam' })).status, 200);
  const again = await startSession(db, sus, { headers: {} });
  const res = await call({ token: again.token }, 'GET', '/api/me');
  assert.equal(res.status, 403);
});

test('deleting your account removes your data only', async () => {
  const db = await getDb();
  const gone = await makeUser(db, 'gone@example.com');
  await call(gone, 'POST', '/api/templates', { name: 'Gone tpl', subject: 'x' });
  assert.equal((await call(gone, 'DELETE', '/api/me', { confirm_email: 'wrong@example.com' })).status, 400);
  assert.equal((await call(gone, 'DELETE', '/api/me', { confirm_email: 'gone@example.com' })).status, 200);
  assert.equal(await db.prepare('SELECT id FROM users WHERE id = ?').get(gone.id), undefined);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM templates WHERE name = 'Gone tpl'").get()).n, 0);
  assert.ok(await db.prepare('SELECT id FROM templates WHERE id = ?').get(people.ann.templateId), "Ann's data is untouched");
});

test('the click link only redirects to links that were in the email', async () => {
  const res = await fetch(`${base}/api/track/click/999999?url=${encodeURIComponent('https://evil.example')}`, { redirect: 'manual' });
  assert.equal(res.status, 404);
});

test("the worker never sends one customer's email through another customer's mailbox", async () => {
  const db = await getDb();
  const { processNextItem } = require('../scheduler');
  await db.prepare("INSERT INTO accounts (email, type, status, user_id, smtp_host) VALUES ('ben-sender@example.com', 'smtp', 'active', ?, '127.0.0.1')").run(people.ben.id);
  const benAccount = (await db.prepare("SELECT id FROM accounts WHERE email = 'ben-sender@example.com'").get()).id;
  const camp = await db.prepare("INSERT INTO campaigns (name, subject, body_html, contact_list, status, start_time, end_time, user_id) VALUES ('Ann live', 'Hi', '<p>Hi</p>', 'ann-leads', 'sending', '00:00', '23:59', ?)").run(people.ann.id);
  const campaignId = camp.lastInsertRowid;
  await db.prepare("INSERT INTO queue (campaign_id, recipient_email, account_id, status, scheduled_at, user_id) VALUES (?, 'x@example.com', ?, 'pending', ?, ?)")
    .run(campaignId, benAccount, new Date(Date.now() - 1000).toISOString(), people.ann.id);

  await processNextItem();
  const row = await db.prepare('SELECT status FROM queue WHERE campaign_id = ?').get(campaignId);
  assert.equal(row.status, 'failed');
  const ben = await db.prepare('SELECT daily_sent FROM accounts WHERE id = ?').get(benAccount);
  assert.equal(ben.daily_sent, 0, "Ben's mailbox was not used");
});
