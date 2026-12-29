/**
 * Phase 1 backend: saved verification, launch skipping, Quick Send, Do not
 * contact, campaign summary/form/test, preferences, tracker history, inbox
 * filters and the dashboard. Runs the real app on a temporary SQLite database.
 */
process.env.USE_SQLITE = 'true';
process.env.DATABASE_URL = '';
process.env.ENABLE_SCHEDULER = 'false';
process.env.JWT_SECRET = 'phase1-test-secret';
process.env.ADMIN_EMAIL = 'boss@example.com';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getDb } = require('../db');
const { startSession } = require('../lib/sessions');

let server;
let base;
let ann;
let ben;

async function makeUser(db, email) {
  await db.prepare('INSERT INTO users (email, name, role) VALUES (?, ?, ?) ON CONFLICT (email) DO NOTHING').run(email, email.split('@')[0], 'user');
  const user = await db.prepare('SELECT id, email FROM users WHERE email = ?').get(email);
  const { token } = await startSession(db, user, { headers: {} });
  return { ...user, token };
}

async function call(who, method, path, body) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { Authorization: `Bearer ${who.token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch (_) { json = text; }
  return { status: res.status, body: json };
}

test.before(async () => {
  const db = await getDb();
  ann = await makeUser(db, 'ann@example.com');
  ben = await makeUser(db, 'ben@example.com');
  // A mailbox whose sends fail fast (nothing listens on port 1): enough to queue.
  await db.prepare("INSERT INTO accounts (email, type, status, smtp_host, smtp_port, smtp_user, smtp_pass, user_id) VALUES ('ann-box@example.com', 'smtp', 'active', '127.0.0.1', 1, 'u', 'p', ?)").run(ann.id);
  const app = require('../app');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

test('launch skips opt-outs, invalid, malformed and duplicate addresses and says so', async () => {
  const db = await getDb();
  for (const email of ['good@example.com', 'bad@example.com', 'gone@example.com', 'GOOD@example.com', 'not-an-email']) {
    await db.prepare("INSERT INTO contacts (list_name, email, user_id) VALUES ('leads', ?, ?)").run(email, ann.id);
  }
  await db.prepare("UPDATE contacts SET verify_status = 'invalid' WHERE email = 'bad@example.com' AND user_id = ?").run(ann.id);
  assert.equal((await call(ann, 'POST', '/api/suppressions', { emails: ['gone@example.com'] })).status, 200);

  const lists = (await call(ann, 'GET', '/api/contacts/lists')).body;
  const leads = lists.find((l) => l.list_name === 'leads');
  assert.equal(leads.invalid, 1);
  assert.equal(leads.unchecked, 4);
  assert.equal((await call(ann, 'GET', '/api/contacts/leads?status=invalid')).body.length, 1);

  const created = await call(ann, 'POST', '/api/campaigns', { name: 'Skip test', subject: 'Hi {{email}}', body_html: '<p>Hi</p>', contact_list: 'leads' });
  const launched = await call(ann, 'POST', `/api/campaigns/${created.body.id}/launch`, {});
  assert.equal(launched.status, 200, JSON.stringify(launched.body));
  assert.equal(launched.body.recipients_count, 1);
  assert.deepEqual(launched.body.skipped, { unsubscribed: 1, invalid: 1, malformed: 1, duplicate: 1, total: 4 });
  assert.match(launched.body.message, /Skipped 4/);
});

test('Quick Send makes a campaign named by its subject and sends through the normal path', async () => {
  const res = await call(ann, 'POST', '/api/campaigns/quick-send', {
    subject: 'Hello there',
    body_html: '<p>Hi {{first_name}}</p>',
    recipients: [{ email: 'q1@example.com', first_name: 'Q' }, { email: 'gone@example.com' }],
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.recipients_count, 1);
  assert.equal(res.body.skipped.unsubscribed, 1);
  const db = await getDb();
  const c = await db.prepare('SELECT name, user_id FROM campaigns WHERE id = ?').get(res.body.campaign_id);
  assert.equal(c.name, 'Quick send: Hello there');
  assert.equal(c.user_id, ann.id);
  const q = await db.prepare('SELECT fields FROM queue WHERE campaign_id = ?').get(res.body.campaign_id);
  assert.deepEqual(JSON.parse(q.fields), { first_name: 'Q' });

  // Nothing sendable: refused, and no empty draft is left behind.
  const before = (await db.prepare('SELECT COUNT(*) AS n FROM campaigns WHERE user_id = ?').get(ann.id)).n;
  const none = await call(ann, 'POST', '/api/campaigns/quick-send', { subject: 'x', body_html: 'x', recipients: [{ email: 'gone@example.com' }] });
  assert.equal(none.status, 400);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM campaigns WHERE user_id = ?').get(ann.id)).n, before);

  // Someone with no mailbox is told to connect one.
  const noBox = await call(ben, 'POST', '/api/campaigns/quick-send', { subject: 'x', body_html: 'x', recipients: [{ email: 'a@example.com' }] });
  assert.equal(noBox.status, 400);
  assert.match(noBox.body.error, /mailbox/i);
});

test('Quick Send never swaps a paused mailbox for another, and can be checked before it goes', async () => {
  const db = await getDb();
  const paused = Number((await db.prepare("INSERT INTO accounts (email, type, status, user_id) VALUES ('paused@example.com', 'smtp', 'paused', ?)").run(ann.id)).lastInsertRowid);
  const bens = Number((await db.prepare("INSERT INTO accounts (email, type, status, user_id) VALUES ('ben-off@example.com', 'smtp', 'paused', ?)").run(ben.id)).lastInsertRowid);
  const email = { subject: 'Hi {{first_name}}', body_html: '<p>About {{niche}}</p>', recipients: [{ email: 'q2@example.com', first_name: 'Q' }, { email: 'gone@example.com' }, { email: 'nope' }] };
  const count = async () => (await db.prepare('SELECT COUNT(*) AS n FROM campaigns').get()).n;
  const before = await count();

  for (const chosen of [{ sender_ids: [paused] }, { account_id: paused }]) {
    const res = await call(ann, 'POST', '/api/campaigns/quick-send', { ...email, ...chosen });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /mailboxes you chose can’t send/);
  }
  const others = await call(ann, 'POST', '/api/campaigns/quick-send', { ...email, sender_ids: [bens] });
  assert.equal(others.status, 400);
  assert.match(others.body.error, /your own mailboxes/);

  const review = await call(ann, 'POST', '/api/campaigns/quick-send/review', email);
  assert.equal(review.status, 200, JSON.stringify(review.body));
  assert.deepEqual(review.body.emails, ['q2@example.com']);
  assert.equal(review.body.people, 1);
  assert.deepEqual([review.body.skipped.unsubscribed, review.body.skipped.malformed], [1, 1]);
  assert.deepEqual(review.body.missing.map((m) => m.field), ['niche']);
  assert.deepEqual(review.body.problems, []);
  assert.equal(await count(), before, 'nothing is left behind');

  const stranger = await call(ann, 'POST', '/api/campaigns/quick-send/test', { ...email, to: 'someone@else.example' });
  assert.equal(stranger.status, 500, 'it really tries to send (the fake mailbox then refuses)');
  // To someone else: one real address, nobody who opted out, and 20 a day (one went above).
  const { resolveTestTarget } = require('../lib/testSend');
  const box = Number((await db.prepare("INSERT INTO accounts (email, type, status, user_id) VALUES ('ann-test@example.com', 'smtp', 'active', ?)").run(ann.id)).lastInsertRowid);
  const target = (to) => resolveTestTarget(db, { user: { id: ann.id, email: 'ann@example.com' } }, { to });
  for (const bad of ['nope', 'a@b.example, c@d.example', 'a@b.example\r\nBcc: c@d.example']) await assert.rejects(target(bad), /complete email address/);
  await assert.rejects(target('gone@example.com'), /asked not to be emailed/);
  for (let i = 0; i < 19; i += 1) assert.equal((await target('Someone@Else.example')).to, 'someone@else.example');
  await assert.rejects(target('someone@else.example'), /20 tests a day/);
  assert.equal((await target('')).to, 'ann@example.com', 'yourself always works');
  await db.prepare('DELETE FROM accounts WHERE id = ?').run(box);
  await db.prepare('DELETE FROM accounts WHERE id IN (?, ?)').run(paused, bens);
});

test('Do not contact: add stops waiting emails; list, search and remove', async () => {
  const db = await getDb();
  const camp = await db.prepare("SELECT id FROM campaigns WHERE name = 'Skip test'").get();
  assert.ok(await db.prepare("SELECT id FROM queue WHERE campaign_id = ? AND recipient_email = 'good@example.com'").get(camp.id));

  const added = await call(ann, 'POST', '/api/suppressions', { emails: ['Good@Example.com', 'nope', 'good@example.com'] });
  assert.equal(added.body.added, 1);
  assert.equal(await db.prepare("SELECT id FROM queue WHERE campaign_id = ? AND LOWER(recipient_email) = 'good@example.com' AND status = 'pending'").get(camp.id), undefined);

  const list = await call(ann, 'GET', '/api/suppressions?q=good');
  assert.equal(list.body.total, 1);
  assert.equal((await call(ben, 'GET', '/api/suppressions')).body.total, 0, "Ben doesn't see Ann's list");
  assert.equal((await call(ben, 'DELETE', '/api/suppressions/good%40example.com')).status, 404);
  assert.equal((await call(ann, 'DELETE', '/api/suppressions/good%40example.com')).status, 200);
});

test('one form shape for create and edit; steps are renumbered and cleaned', async () => {
  const created = await call(ann, 'POST', '/api/campaigns', {
    name: 'Steps', subject: 'S', body_html: '<p>1</p>', contact_list: 'leads',
    steps: [
      { step_number: 5, subject: '', body_html: '<p>second</p>', delay_seconds: 'x' },
      { step_number: 2, subject: 'First', body_html: '<p>first</p>', delay_seconds: 3600 },
    ],
  });
  const form = (await call(ann, 'GET', `/api/campaigns/${created.body.id}/form`)).body;
  assert.equal(form.editable, true);
  assert.deepEqual(form.steps.map((s) => [s.step_number, s.subject, s.delay_seconds]), [[2, 'First', 3600], [3, '', 86400]]);

  form.steps.push({ step_number: 4, subject: 'Third', body_html: '<p>3</p>', body_plain: '', delay_seconds: 0 });
  assert.equal((await call(ann, 'PUT', `/api/campaigns/${created.body.id}`, form)).status, 200);
  const again = (await call(ann, 'GET', `/api/campaigns/${created.body.id}/form`)).body;
  assert.equal(again.steps.length, 3);
  assert.equal(again.steps[2].delay_seconds, 0);
  assert.equal((await call(ben, 'GET', `/api/campaigns/${created.body.id}/form`)).status, 404);
});

test('campaign summary counts per step and overall', async () => {
  const db = await getDb();
  const camp = await db.prepare("SELECT id FROM campaigns WHERE name = 'Skip test'").get();
  await db.prepare("INSERT INTO queue (campaign_id, recipient_email, status, step_number, opens_count, user_id) VALUES (?, 'x@example.com', 'sent', 1, 2, ?)").run(camp.id, ann.id);
  await db.prepare("INSERT INTO campaign_recipients (campaign_id, recipient_email, status, current_step) VALUES (?, 'x@example.com', 'replied', 1)").run(camp.id);
  const s = (await call(ann, 'GET', `/api/campaigns/${camp.id}/summary`)).body;
  assert.equal(s.campaign.name, 'Skip test');
  assert.ok(s.steps.length >= 1);
  assert.ok(s.totals.sent >= 1);
  assert.ok(s.totals.opened >= 1);
  assert.equal(s.totals.replied, 1);
  assert.equal((await call(ben, 'GET', `/api/campaigns/${camp.id}/summary`)).status, 404);
});

test('a test goes to one address, from your own mailbox', async () => {
  const db = await getDb();
  const camp = await db.prepare("SELECT id FROM campaigns WHERE name = 'Skip test'").get();
  const stranger = await call(ann, 'POST', `/api/campaigns/${camp.id}/test`, { to: 'stranger@example' });
  assert.equal(stranger.status, 400);
  assert.match(stranger.body.error, /complete email address/);
  const noStep = await call(ann, 'POST', `/api/campaigns/${camp.id}/test`, { step_number: 9 });
  assert.equal(noStep.status, 400);
  // To yourself it really tries to send (the fake mailbox then refuses).
  const own = await call(ann, 'POST', `/api/campaigns/${camp.id}/test`, {});
  assert.equal(own.status, 500);
  const tpl = await call(ann, 'POST', '/api/templates', { name: 'T', subject: 'S', body_html: '<p>x</p>' });
  assert.equal((await call(ann, 'POST', `/api/templates/${tpl.body.id}/test`, { to: 'stranger@example' })).status, 400);
  assert.equal((await call(ben, 'POST', `/api/templates/${tpl.body.id}/test`, {})).status, 404);
});

test('preferences are saved per account and only known keys are accepted', async () => {
  assert.equal((await call(ann, 'PUT', '/api/preferences/dashboard_sections', { value: ['progress', 'senders'] })).status, 200);
  assert.equal((await call(ann, 'PUT', '/api/preferences/density', { value: 'compact' })).status, 200);
  assert.equal((await call(ann, 'PUT', '/api/preferences/evil', { value: 1 })).status, 400);
  assert.equal((await call(ann, 'PUT', '/api/preferences/density', {})).status, 400);
  assert.deepEqual((await call(ann, 'GET', '/api/preferences')).body, { dashboard_sections: ['progress', 'senders'], density: 'compact' });
  assert.deepEqual((await call(ben, 'GET', '/api/preferences')).body, {});
  await call(ann, 'DELETE', '/api/preferences/density');
  assert.equal((await call(ann, 'GET', '/api/preferences')).body.density, undefined);
});

test('tracker history imports once and stays private', async () => {
  const items = [
    { client_id: 'a1', method: 'bcc', recipient_count: 40, subject: 'Hi', sent_at: '2026-12-01T10:00:00Z' },
    { client_id: 'a2', method: 'mailto', recipient_count: 1 },
  ];
  assert.equal((await call(ann, 'POST', '/api/manual-sends', { items })).body.added, 2);
  assert.equal((await call(ann, 'POST', '/api/manual-sends', { items })).body.added, 0, 'importing again adds nothing');
  const list = (await call(ann, 'GET', '/api/manual-sends')).body;
  assert.equal(list.length, 2);
  assert.deepEqual((await call(ben, 'GET', '/api/manual-sends')).body, []);
  assert.equal((await call(ben, 'DELETE', `/api/manual-sends/${list[0].id}`)).status, 404);
});

test('inbox filters and the dashboard extras', async () => {
  const db = await getDb();
  const box = await db.prepare("SELECT id FROM accounts WHERE email = 'ann-box@example.com'").get();
  await db.prepare("INSERT INTO inbox_messages (account_id, sender_email, recipient_email, subject, message_id, sentiment, is_read, user_id) VALUES (?, 'x@example.com', 'ann-box@example.com', 'Re: deal', 'm1', 'positive', 0, ?)").run(box.id, ann.id);
  await db.prepare("INSERT INTO inbox_messages (account_id, sender_email, recipient_email, subject, message_id, sentiment, is_read, user_id) VALUES (?, 'y@example.com', 'ann-box@example.com', 'Re: other', 'm2', 'negative', 1, ?)").run(box.id, ann.id);
  const camp = await db.prepare("SELECT id FROM campaigns WHERE name = 'Skip test'").get();

  assert.equal((await call(ann, 'GET', '/api/inbox')).body.length, 2);
  assert.equal((await call(ann, 'GET', '/api/inbox?unread=1')).body.length, 1);
  assert.equal((await call(ann, 'GET', '/api/inbox?sentiment=negative')).body[0].sender_email, 'y@example.com');
  assert.equal((await call(ann, 'GET', `/api/inbox?campaign_id=${camp.id}`)).body.length, 1, 'only replies from that campaign');
  assert.equal((await call(ann, 'GET', '/api/inbox?q=deal')).body.length, 1);

  const dash = (await call(ann, 'GET', '/api/dashboard')).body;
  assert.ok(Array.isArray(dash.progress) && dash.progress.length >= 1);
  assert.equal(dash.senders[0].email, 'ann-box@example.com');
  assert.equal(dash.stats.unread_replies, 1);
  assert.deepEqual((await call(ben, 'GET', '/api/dashboard')).body.senders, []);
});

test('search finds only your own campaigns, lists, contacts and templates', async () => {
  const db = await getDb();
  await db.prepare("INSERT INTO contacts (list_name, email, fields, user_id) VALUES ('zebra list', 'zed@example.com', ?, ?)").run(JSON.stringify({ name: 'Zelda Zebra' }), ann.id);
  await db.prepare("INSERT INTO contacts (list_name, email, user_id) VALUES ('zebra secret', 'zz@example.com', ?)").run(ben.id);

  const mine = await call(ann, 'GET', '/api/search?q=zebra');
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.body.lists.map((l) => l.list_name), ['zebra list']);
  assert.equal(mine.body.contacts.length, 1, 'finds the contact by a name in its fields');
  assert.equal(mine.body.contacts[0].email, 'zed@example.com');

  const theirs = await call(ben, 'GET', '/api/search?q=zebra');
  assert.deepEqual(theirs.body.lists.map((l) => l.list_name), ['zebra secret']);
  assert.ok(!theirs.body.contacts.some((c) => c.email === 'zed@example.com'));

  // One letter returns nothing; % and _ are plain characters, not wildcards.
  assert.equal((await call(ann, 'GET', '/api/search?q=z')).body.lists.length, 0);
  assert.equal((await call(ann, 'GET', '/api/search?q=%25%25')).body.contacts.length, 0);
});

test('settings: company name and time zone are checked, saved per account, and shown on unsubscribe', async () => {
  assert.equal((await call(ann, 'POST', '/api/auth/settings', { TIME_ZONE: 'Mars/Olympus' })).status, 400);
  assert.equal((await call(ann, 'POST', '/api/auth/settings', { COMPANY_NAME: 'x'.repeat(81) })).status, 400);
  assert.equal((await call(ann, 'POST', '/api/auth/settings', { DAILY_LIMIT_DEFAULT: '0' })).status, 400);

  const ok = await call(ann, 'POST', '/api/auth/settings', { COMPANY_NAME: '  Ann <Co>  ', TIME_ZONE: 'Africa/Lagos' });
  assert.equal(ok.status, 200);
  const mine = (await call(ann, 'GET', '/api/auth/settings')).body;
  assert.equal(mine.COMPANY_NAME, 'Ann <Co>');
  assert.equal(mine.TIME_ZONE, 'Africa/Lagos');
  assert.equal((await call(ben, 'GET', '/api/auth/settings')).body.COMPANY_NAME, '', "Ben doesn't see Ann's name");

  // The unsubscribe page names the sender's company, safely escaped.
  const db = await getDb();
  const { unsubscribeToken } = require('../lib/unsubscribe');
  const camp = await db.prepare("INSERT INTO campaigns (name, subject, body_html, contact_list, status, user_id) VALUES ('Unsub page', 's', 'b', 'leads', 'completed', ?)").run(ann.id);
  const q = await db.prepare("INSERT INTO queue (campaign_id, recipient_email, status, user_id) VALUES (?, 'reader@example.com', 'sent', ?)").run(camp.lastInsertRowid, ann.id);
  const id = q.lastInsertRowid;
  const page = await (await fetch(`${base}/api/track/unsubscribe/${id}?t=${unsubscribeToken(id)}`)).text();
  assert.match(page, /Stop receiving emails from Ann &lt;Co&gt;\?/);
});

test('layout preferences: phone tabs and start page can be saved; unknown keys cannot', async () => {
  assert.equal((await call(ann, 'PUT', '/api/preferences/mobile_tabs', { value: ['/dashboard', '/inbox', '/contacts', '/send'] })).status, 200);
  assert.equal((await call(ann, 'PUT', '/api/preferences/start_page', { value: '/inbox' })).status, 200);
  assert.equal((await call(ann, 'PUT', '/api/preferences/not_a_thing', { value: 1 })).status, 400);
  const prefs = (await call(ann, 'GET', '/api/preferences')).body;
  assert.deepEqual(prefs.mobile_tabs, ['/dashboard', '/inbox', '/contacts', '/send']);
  assert.equal(prefs.start_page, '/inbox');
  assert.equal((await call(ben, 'GET', '/api/preferences')).body.start_page, undefined);
});
