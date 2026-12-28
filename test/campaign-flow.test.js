/**
 * A campaign from first draft to last follow-up, through the real app: saving
 * half-finished drafts, what launch refuses, follow-ups, editing while paused,
 * duplicating, retrying, and the people in it. Emails go to a pretend mail
 * server on this computer.
 */
process.env.USE_SQLITE = 'true';
process.env.DATABASE_URL = '';
process.env.ENABLE_SCHEDULER = 'false';
process.env.JWT_SECRET = 'campaign-flow-test-secret';
delete process.env.TRACKING_BASE_URL;
delete process.env.SCHEDULER_BATCH_SIZE;

const test = require('node:test');
const assert = require('node:assert/strict');
const { getDb } = require('../db');
const { startSession } = require('../lib/sessions');
const { processNextItem } = require('../scheduler');
const pretendMailServer = require('./helpers/pretendMailServer');

let db;
let mail;
let server;
let base;
let next = 1;

async function makeUser() {
  const email = `owner${next++}@example.com`;
  await db.prepare("INSERT INTO users (email, name, role) VALUES (?, 'Owner', 'user')").run(email);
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

/** A mailbox without a wait between emails, so one run sends everything that is due. */
async function makeMailbox(user, extra = {}) {
  const row = {
    email: `box${next++}@sender.example`, type: 'smtp', status: 'active', daily_limit: 100, ramp_enabled: 0, min_gap_seconds: 0, max_gap_seconds: 0,
    smtp_host: '127.0.0.1', smtp_port: mail.port, smtp_secure: 0, smtp_user: 'test', smtp_pass: 'test', user_id: user.id, ...extra,
  };
  const cols = Object.keys(row);
  const r = await db.prepare(`INSERT INTO accounts (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...Object.values(row));
  return { id: Number(r.lastInsertRowid), email: row.email };
}

async function addContacts(user, list, emails, extra = {}) {
  for (const email of emails) {
    const row = { list_name: list, email, user_id: user.id, ...extra };
    const cols = Object.keys(row);
    await db.prepare(`INSERT INTO contacts (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...Object.values(row));
  }
}

/** Someone with a mailbox and a list, ready to make campaigns. */
async function owner(people = ['ada@lead.example']) {
  const user = await makeUser();
  user.mailbox = await makeMailbox(user);
  await addContacts(user, 'leads', people);
  return user;
}

const ALWAYS = { start_time: '00:00', end_time: '23:59' };
const FIRST = { subject: 'First', body_html: '<p>first email</p>' };
const followUp = (n, text, extra = {}) => ({ step_number: n, subject: '', body_html: `<p>${text}</p>`, delay_seconds: 3 * 86400, ...extra });

async function create(user, extra = {}) {
  const res = await call(user, 'POST', '/api/campaigns', { name: `Campaign ${next++}`, contact_list: 'leads', ...FIRST, ...ALWAYS, ...extra });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.id;
}
const launch = (user, id) => call(user, 'POST', `/api/campaigns/${id}/launch`, {});
const statusOf = async (id) => (await db.prepare('SELECT status FROM campaigns WHERE id = ?').get(id)).status;

/** What went out, in order: "subject: text" per email. */
async function wentOut(id) {
  const rows = await db.prepare("SELECT final_subject, final_body FROM queue WHERE campaign_id = ? AND status = 'sent' ORDER BY sent_at, id").all(id);
  return rows.map((r) => `${r.final_subject}: ${r.final_body.replace(/<[^>]+>/g, '')}`);
}

/** The days pass: everything that is waiting becomes due, and the worker runs. */
async function laterOn(id) {
  await db.prepare("UPDATE queue SET scheduled_at = ? WHERE campaign_id = ? AND status = 'pending'").run(new Date(Date.now() - 1000).toISOString(), id);
  await processNextItem();
}

test.before(async () => {
  db = await getDb();
  mail = await pretendMailServer();
  server = require('../app').listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (mail) await mail.close();
});

test('the first email goes out first, then each follow-up in its turn', async () => {
  const ann = await owner();
  const id = await create(ann, { steps: [followUp(2, 'second email'), followUp(3, 'third email', { subject: 'New subject' })] });
  assert.equal((await launch(ann, id)).status, 200);
  assert.deepEqual(await wentOut(id), ['First: first email']);

  await laterOn(id);
  await laterOn(id);
  assert.deepEqual(await wentOut(id), ['First: first email', 'Re: First: second email', 'New subject: third email']);
  assert.equal(await statusOf(id), 'completed');

  const { steps } = (await call(ann, 'GET', `/api/campaigns/${id}/form`)).body;
  assert.deepEqual(steps.map((s) => s.step_number), [2, 3], 'the edit screen shows both follow-ups');
});

test('follow-ups edited while a campaign is paused go out with their new text', async () => {
  const ann = await owner();
  const id = await create(ann, { steps: [followUp(2, 'old text')] });
  await launch(ann, id);
  await call(ann, 'POST', `/api/campaigns/${id}/pause`);
  const form = (await call(ann, 'GET', `/api/campaigns/${id}/form`)).body;
  form.steps.at(-1).body_html = '<p>new text</p>';
  assert.equal((await call(ann, 'PUT', `/api/campaigns/${id}`, form)).status, 200);
  await call(ann, 'POST', `/api/campaigns/${id}/resume`);
  await laterOn(id);
  assert.equal((await wentOut(id)).at(-1), 'Re: First: new text');
});

test('changing one thing leaves the rest of a campaign as it was', async () => {
  const ann = await owner();
  const id = await create(ann);
  assert.equal((await call(ann, 'PUT', `/api/campaigns/${id}`, { name: 'Renamed' })).status, 200);
  const form = (await call(ann, 'GET', `/api/campaigns/${id}/form`)).body;
  assert.deepEqual([form.name, form.subject, form.body_html], ['Renamed', FIRST.subject, FIRST.body_html]);
});

test('a draft can be saved half-finished, and is never sent like that', async () => {
  const ann = await owner();
  const { id } = (await call(ann, 'POST', '/api/campaigns', { name: 'Only a name', contact_list: 'leads', ...ALWAYS })).body;
  const form = (await call(ann, 'GET', `/api/campaigns/${id}/form`)).body;
  assert.deepEqual([form.subject, form.body_html], ['', ''], 'no made-up text');
  mail.received.length = 0;
  const res = await launch(ann, id);
  assert.equal(res.status, 400);
  assert.deepEqual(res.body.problems.map((p) => [p.step, p.message]), [['email', 'Write a subject or a message for the first email.']]);
  assert.deepEqual(mail.received, []);
  // Drafts from an earlier version of the app can hold its stand-in text.
  await db.prepare("UPDATE campaigns SET subject = 'Hi', body_html = '<p>This campaign is ready for editing.</p><p>Replace this placeholder content with your outreach message.</p>' WHERE id = ?").run(id);
  assert.equal((await launch(ann, id)).status, 400);
  assert.equal(await statusOf(id), 'draft');
});

test('an email goes out without a subject or without a message, and an empty part stays empty', async () => {
  const ann = await owner();
  const noSubject = await create(ann, { subject: '', steps: [followUp(2, 'second email')] });
  assert.equal((await launch(ann, noSubject)).status, 200);
  await laterOn(noSubject);
  assert.deepEqual(await wentOut(noSubject), [': first email', ': second email']);

  // Only a subject: neither the follow-up nor version B borrows the first email's text.
  const noMessage = await create(ann, { steps: [{ ...followUp(2, ''), subject: 'Just this', body_html: '' }] });
  assert.equal((await launch(ann, noMessage)).status, 200);
  await laterOn(noMessage);
  assert.deepEqual(await wentOut(noMessage), ['First: first email', 'Just this: ']);
});

test('only a draft can be launched: a finished campaign keeps its history and nobody is emailed twice', async () => {
  const ann = await owner();
  const id = await create(ann);
  await launch(ann, id);
  assert.equal(await statusOf(id), 'completed');
  mail.received.length = 0;
  const again = await launch(ann, id);
  assert.equal(again.status, 400);
  assert.deepEqual(mail.received, []);
  assert.deepEqual(await wentOut(id), ['First: first email']);
});

test('someone marked as unsubscribed gets nothing from later campaigns either', async () => {
  const ann = await owner(['ada@lead.example', 'bob@lead.example']);
  const id = await create(ann, { steps: [followUp(2, 'second email')] });
  await launch(ann, id);
  const res = await call(ann, 'POST', `/api/campaigns/${id}/recipients/status`, { email: 'ada@lead.example', status: 'unsubscribed' });
  assert.equal(res.status, 200);
  await laterOn(id);
  const later = await create(ann);
  mail.received.length = 0;
  await launch(ann, later);
  assert.deepEqual(mail.received, ['bob@lead.example']);
  assert.equal((await call(ann, 'POST', `/api/campaigns/${id}/recipients/status`, { email: 'bob@lead.example', status: 'whatever' })).status, 400);
});

test('pause and resume only work on a campaign that is running or paused', async () => {
  const ann = await owner();
  const draft = await create(ann);
  for (const action of ['pause', 'resume']) assert.equal((await call(ann, 'POST', `/api/campaigns/${draft}/${action}`)).status, 400, action);
  assert.equal(await statusOf(draft), 'draft');
});

test('Review shows what Launch then does', async () => {
  const ann = await owner(['ada@lead.example', 'bob@lead.example', 'ADA@lead.example', 'not-an-address']);
  await addContacts(ann, 'leads', ['gone@lead.example'], { verify_status: 'invalid' });
  await addContacts(ann, 'leads', ['stop@lead.example', 'cy@lead.example'], { verify_status: 'risky', fields: '{"first_name":"Cy"}' });
  await call(ann, 'POST', '/api/suppressions', { emails: ['stop@lead.example'] });
  const id = await create(ann, { body_html: '<p>Hi {{first_name}}</p>', steps: [followUp(2, 'and {{city}}')] });

  const review = (await call(ann, 'GET', `/api/campaigns/${id}/review`)).body;
  assert.deepEqual([review.people, review.risky, review.unchecked, review.problems], [3, 1, 2, []]);
  assert.deepEqual(review.skipped, { unsubscribed: 1, invalid: 1, malformed: 1, duplicate: 1, total: 4 });
  assert.deepEqual(review.missing, [{ field: 'first_name', people: 2, shows: 'ada' }, { field: 'city', people: 3, shows: '' }]);
  assert.deepEqual(review.senders.map((s) => s.email), [ann.mailbox.email]);
  assert.ok(Date.now() - Date.parse(review.first_send_at) < 60000, 'its hours are open now');

  const launched = (await launch(ann, id)).body;
  assert.deepEqual([launched.recipients_count, launched.skipped], [review.people, review.skipped]);

  // Nothing filled in yet: Review lists everything that is missing, each with the step to go to.
  const ben = await makeUser();
  const empty = (await call(ben, 'POST', '/api/campaigns', { name: 'Empty', steps: [followUp(2, '')] })).body.id;
  const missing = (await call(ben, 'GET', `/api/campaigns/${empty}/review`)).body.problems;
  assert.deepEqual(missing.map((p) => p.step), ['basics', 'basics', 'email', 'followups']);
});

test('a campaign only sends from the mailboxes chosen for it', async () => {
  const ann = await owner(['a@lead.example', 'b@lead.example', 'c@lead.example']);
  const second = await makeMailbox(ann);
  const third = await makeMailbox(ann);
  const ben = await owner();
  const usedBy = async (id) => (await db.prepare("SELECT DISTINCT account_id FROM queue WHERE campaign_id = ? ORDER BY account_id").all(id)).map((r) => Number(r.account_id));

  const id = await create(ann, { sender_ids: [second.id, third.id] });
  await launch(ann, id);
  assert.deepEqual(await usedBy(id), [second.id, third.id]);
  assert.deepEqual(await usedBy((await launch(ann, await create(ann))).body.campaign_id), [ann.mailbox.id, second.id, third.id], 'all of them by default');

  const theirs = await call(ann, 'POST', '/api/campaigns', { name: 'x', sender_ids: [ben.mailbox.id] });
  assert.equal(theirs.status, 400, 'not someone else’s');
  assert.equal((await call(ann, 'POST', '/api/campaigns', { name: 'x', sender_ids: [] })).status, 400);

  await db.prepare("UPDATE accounts SET status = 'paused' WHERE id = ?").run(third.id);
  const refused = await launch(ann, await create(ann, { sender_ids: [third.id] }));
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /mailboxes you chose/);
});

test('while a campaign is paused, its emails can change but not its people', async () => {
  const ann = await owner(['ada@lead.example', 'bob@lead.example']);
  await addContacts(ann, 'others', ['eve@lead.example']);
  const second = await makeMailbox(ann);
  const id = await create(ann, { sender_ids: [ann.mailbox.id], steps: [followUp(2, 'one'), followUp(3, 'two')] });
  await launch(ann, id); // Ada's goes out, Bob's waits its turn
  assert.equal((await call(ann, 'PUT', `/api/campaigns/${id}`, { name: 'x' })).status, 400, 'not while it is sending');
  await call(ann, 'POST', `/api/campaigns/${id}/pause`);

  const form = (await call(ann, 'GET', `/api/campaigns/${id}/form`)).body;
  const save = (changes) => call(ann, 'PUT', `/api/campaigns/${id}`, { ...form, ...changes });
  for (const [changes, reason] of [[{ steps: [{ ...form.steps[0], body_html: '<p> </p>' }] }, /Follow-up 1 is empty/], [{ subject: '', body_html: '' }, /Write a subject or a message/]]) {
    const res = await save(changes);
    assert.equal(res.status, 400);
    assert.match(res.body.error, reason);
  }

  // Ada waits for follow-up 1. Without it, she gets the one after it, at the same time.
  const waiting = () => db.prepare("SELECT recipient_email, account_id, step_number, scheduled_at FROM queue WHERE campaign_id = ? AND status = 'pending' ORDER BY recipient_email").all(id);
  const before = await waiting();
  assert.equal((await save({ contact_list: 'others', send_order: 'random', sender_ids: [second.id], steps: [form.steps[1]] })).status, 200);
  const after = await waiting();
  assert.deepEqual(after.map((r) => [r.recipient_email, Number(r.account_id), r.step_number]), [
    ['ada@lead.example', ann.mailbox.id, 2], // a follow-up comes from the mailbox she already knows
    ['bob@lead.example', second.id, 1],
  ]);
  assert.deepEqual(after.map((r) => r.scheduled_at), before.map((r) => r.scheduled_at));
  const saved = (await call(ann, 'GET', `/api/campaigns/${id}/form`)).body;
  assert.deepEqual([saved.contact_list, saved.send_order, saved.steps.map((s) => [s.step_number, s.body_html])], ['leads', 'series', [[2, '<p>two</p>']]]);

  // Without any follow-ups, only Bob's first email is left.
  assert.equal((await call(ann, 'PUT', `/api/campaigns/${id}`, { ...saved, steps: [] })).status, 200);
  assert.deepEqual((await waiting()).map((r) => r.recipient_email), ['bob@lead.example']);
  await call(ann, 'POST', `/api/campaigns/${id}/resume`);
  await laterOn(id);
  assert.deepEqual([await statusOf(id), await wentOut(id)], ['completed', ['First: first email', 'First: first email']]);
  assert.equal((await call(ann, 'PUT', `/api/campaigns/${id}`, { name: 'x' })).status, 400, 'a finished campaign stays as it was');
});

test('a duplicate is a new draft with the same emails and settings', async () => {
  const ann = await owner();
  const id = await create(ann, { ...ALWAYS, send_days: [1, 2], time_zone: 'Africa/Lagos', sender_ids: [ann.mailbox.id], steps: [followUp(2, 'one')] });
  const original = (await call(ann, 'GET', `/api/campaigns/${id}/form`)).body;
  await db.prepare("UPDATE campaigns SET send_days = NULL WHERE id = ?").run(id);
  await launch(ann, id);
  await db.prepare("UPDATE campaigns SET send_days = '1,2' WHERE id = ?").run(id);
  mail.received.length = 0;

  const copy = (await call(ann, 'POST', `/api/campaigns/${id}/duplicate`)).body;
  const form = (await call(ann, 'GET', `/api/campaigns/${copy.id}/form`)).body;
  assert.equal(form.name, `${original.name} (copy)`);
  const same = ({ id: _, name, steps, ...rest }) => ({ ...rest, steps: steps.map((s) => ({ ...s, id: 0, campaign_id: 0, created_at: 0 })) });
  assert.deepEqual(same(form), same(original));
  assert.deepEqual([copy.people, mail.received], [1, []]);

  await db.prepare("DELETE FROM contacts WHERE user_id = ?").run(ann.id);
  const later = (await call(ann, 'POST', `/api/campaigns/${id}/duplicate`)).body;
  assert.equal((await call(ann, 'GET', `/api/campaigns/${later.id}/form`)).body.contact_list, '', 'a list without people is not kept');
});

test('"Retry failed" brings back this campaign’s failed emails, from another mailbox if theirs is gone', async () => {
  const ann = await owner();
  const other = await create(ann);
  const id = await create(ann, { steps: [followUp(2, 'second')] });
  await launch(ann, other);
  await launch(ann, id);
  assert.equal((await call(ann, 'POST', `/api/campaigns/${id}/retry-all`)).status, 400, 'nothing has failed');

  await db.prepare("UPDATE queue SET status = 'failed' WHERE user_id = ? AND status = 'pending'").run(ann.id);
  await db.prepare("UPDATE queue SET status = 'failed' WHERE campaign_id = ?").run(other);
  await db.prepare("UPDATE campaigns SET failed_count = 1, status = 'completed' WHERE user_id = ?").run(ann.id);
  await call(ann, 'DELETE', `/api/accounts/${ann.mailbox.id}`);
  await makeMailbox(ann);

  const res = (await call(ann, 'POST', `/api/campaigns/${id}/retry-all`)).body;
  assert.deepEqual([res.requeued, res.sent, res.failed, res.waiting], [1, 1, 0, 0], JSON.stringify(res));
  assert.deepEqual((await wentOut(id)).at(-1), 'Re: First: second');
  const left = await db.prepare('SELECT status, failed_count FROM campaigns WHERE id = ?').get(id);
  assert.deepEqual([left.status, left.failed_count], ['completed', 0]);
  assert.equal((await db.prepare('SELECT status FROM queue WHERE campaign_id = ?').get(other)).status, 'failed', 'other campaigns are left alone');
});

test('an imported draft comes with its people, until another list is chosen', async () => {
  const ann = await owner(['leads@lead.example']);
  const imported = async () => (await call(ann, 'POST', '/api/campaigns/create-from-csv', {
    name: 'Imported', subjects: ['One', 'Two'], html_template: '<p>Hi {{first_name}}</p>', ...ALWAYS,
    recipients: [{ email: 'ada@lead.example', first_name: 'Ada' }, { first_name: 'No address' }, { email: 'bob@lead.example', first_name: 'Bob' }],
  })).body.campaign_id;

  const id = await imported();
  const form = (await call(ann, 'GET', `/api/campaigns/${id}/form`)).body;
  assert.deepEqual([form.people, form.samples.map((s) => s.email)], [2, ['ada@lead.example', 'bob@lead.example']]);
  assert.equal((await call(ann, 'GET', '/api/campaigns')).body[0].people, 2);
  await launch(ann, id);
  await laterOn(id);
  const sent = (await wentOut(id)).map((line) => line.split(': '));
  assert.deepEqual([sent.map((s) => s[0]).sort(), sent.map((s) => s[1]).sort()], [['One', 'Two'], ['Hi Ada', 'Hi Bob']], 'its subjects take turns');

  const changed = await imported();
  await call(ann, 'PUT', `/api/campaigns/${changed}`, { contact_list: 'leads' });
  mail.received.length = 0;
  await launch(ann, changed);
  assert.deepEqual(mail.received, ['leads@lead.example']);
});

test('versions take turns, and every mailbox sends each of them', async () => {
  const ann = await owner(Array.from({ length: 8 }, (_, i) => `p${i}@lead.example`));
  const second = await makeMailbox(ann);
  const id = await create(ann, { content_mode: 'rotation', content_variations: [{ subject: 'A', body_html: '<p>a</p>' }, { subject: 'B', body_html: '<p>b</p>' }] });
  await launch(ann, id);
  await laterOn(id);
  const rows = await db.prepare("SELECT account_id, final_subject, COUNT(*) AS n FROM queue WHERE campaign_id = ? AND status = 'sent' GROUP BY account_id, final_subject ORDER BY account_id, final_subject").all(id);
  assert.deepEqual(rows.map((r) => [Number(r.account_id), r.final_subject, Number(r.n)]), [[ann.mailbox.id, 'A', 2], [ann.mailbox.id, 'B', 2], [second.id, 'A', 2], [second.id, 'B', 2]]);
  const previews = (await call(ann, 'GET', `/api/campaigns/${id}/preview`)).body;
  assert.deepEqual(previews.map((p) => [p.version, p.subject]), [[1, 'A'], [2, 'B'], [1, 'A']]);
});

test('an email carries a plain-text version and a way to unsubscribe', async () => {
  const ann = await owner();
  await db.prepare("UPDATE contacts SET fields = ? WHERE user_id = ?").run('{"first_name":"Ada"}', ann.id);
  const id = await create(ann, { body_html: '<p>Hi {{first_name}}, <b>welcome</b></p><p><a href="{{unsubscribe_link}}">Unsubscribe</a></p>' });
  mail.messages.length = 0;
  await call(ann, 'POST', `/api/campaigns/${id}/test`, {});
  await launch(ann, id);
  const [trial, real] = mail.messages.map((m) => m.replace(/=\n/g, '').replace(/=3D/g, '='));
  const link = `mailto:${ann.mailbox.email}?subject=unsubscribe`;
  for (const email of [trial, real]) {
    assert.match(email, /Content-Type: multipart\/alternative/);
    assert.ok(email.includes(`Hi Ada, welcome\n\nUnsubscribe (${link.slice(7)})`), email);
    assert.ok(email.includes(`<a href="${link}">Unsubscribe</a>`), email);
  }
  assert.match(trial, /^Subject: \[Test\] First$/m);
  // Before it is saved, a test sends the text on the screen.
  mail.messages.length = 0;
  await call(ann, 'POST', `/api/campaigns/${id}/test`, { subject: 'Typed', body_html: '<p>just now, {{first_name}}</p>' });
  assert.match(mail.messages[0], /Subject: \[Test\] Typed[\s\S]*just now, Ada/);
});

test('you can see where each person is, search them, and read what they got', async () => {
  const ann = await owner(['ada@lead.example', 'bob@lead.example', 'cy@lead.example', 'nobody@lead.example', 'eve@lead.example']);
  await db.prepare("UPDATE contacts SET fields = ? WHERE user_id = ? AND email = 'bob@lead.example'").run('{"first_name":"Bob","last_name":"Stone"}', ann.id);
  const id = await create(ann, { steps: [followUp(2, 'second')] });
  await launch(ann, id);
  await laterOn(id); // everyone's first email; Ada has her follow-up too
  await db.prepare("UPDATE queue SET status = 'failed' WHERE campaign_id = ? AND recipient_email = 'nobody@lead.example'").run(id);
  await call(ann, 'POST', `/api/campaigns/${id}/recipients/status`, { email: 'BOB@lead.example', status: 'replied' });
  await call(ann, 'POST', `/api/campaigns/${id}/recipients/status`, { email: 'cy@lead.example', status: 'unsubscribed' });

  const people = (query = '') => call(ann, 'GET', `/api/campaigns/${id}/recipients${query}`).then((r) => r.body);
  const all = await people();
  assert.deepEqual(all.counts, { all: 5, waiting: 1, sent: 1, replied: 1, failed: 1, unsubscribed: 1 });
  const state = Object.fromEntries(all.rows.map((r) => [r.email.split('@')[0], [r.state, r.step]]));
  assert.deepEqual(state, { ada: ['sent', 2], bob: ['replied', 1], cy: ['unsubscribed', 1], nobody: ['failed', 1], eve: ['waiting', 2] });
  assert.match(all.rows.find((r) => r.state === 'failed').error, /^This address doesn’t exist\.$/);
  assert.deepEqual([(await people('?q=stone')).rows[0].name, (await people('?q=stone')).total], ['Bob Stone', 1]);
  assert.equal((await people('?q=%25')).total, 0, 'a percent sign is just a sign');
  assert.deepEqual((await people('?status=waiting')).rows.map((r) => r.email), ['eve@lead.example']);
  assert.deepEqual([(await people('?limit=2&offset=4')).rows.length, (await people('?limit=2')).total], [1, 5]);

  const ada = (await call(ann, 'GET', `/api/campaigns/${id}/recipients/ada@lead.example`)).body;
  assert.deepEqual(ada.emails.map((e) => [e.step, e.status, e.subject, e.body_html, e.sender]), [
    [1, 'sent', 'First', '<p>first email</p>', ann.mailbox.email],
    [2, 'sent', 'Re: First', '<p>second</p>', ann.mailbox.email],
  ]);
  assert.equal((await call(ann, 'GET', `/api/campaigns/${id}/recipients/who@lead.example`)).status, 404);

  const summary = (await call(ann, 'GET', `/api/campaigns/${id}/summary`)).body;
  assert.deepEqual(summary.steps.map((s) => [s.step_number, s.subject, s.sent, s.waiting, s.replied]), [[1, 'First', 4, 0, 1], [2, '', 1, 1, 0]]);
  assert.deepEqual(summary.failures.map((f) => f.people), [1]);
  const [listed] = (await call(ann, 'GET', '/api/campaigns')).body;
  assert.deepEqual([listed.people, listed.reached, listed.sent, listed.replied, listed.failed, listed.waiting, listed.follow_ups], [5, 4, 5, 1, 1, 1, 1]);

  const log = (await call(ann, 'GET', `/api/campaigns/${id}/activity`)).body;
  assert.match(log.find((l) => l.status === 'failed').reason, /^This address doesn’t exist\.$/);
  const older = (await call(ann, 'GET', `/api/campaigns/${id}/activity?before=${log[1].id}&limit=2`)).body;
  assert.deepEqual(older.map((l) => l.id), log.slice(2, 4).map((l) => l.id));
});

test('an email the other side can’t take yet is tried again, and the log says when', async () => {
  const ann = await owner(['busy@lead.example']);
  const id = await create(ann);
  await launch(ann, id);
  await laterOn(id);
  const [refused] = (await call(ann, 'GET', `/api/campaigns/${id}/activity`)).body.filter((l) => l.status === 'retry');
  assert.ok(Date.parse(refused.retry_at) > Date.now());
});

test('it says when a campaign sends next, or why it can’t', async () => {
  const ann = await owner(['ada@lead.example', 'bob@lead.example']);
  const id = await create(ann);
  await launch(ann, id);
  const next = async () => {
    const [{ next_send_at, blocked }] = (await call(ann, 'GET', '/api/campaigns')).body;
    return [next_send_at && Math.round((Date.parse(next_send_at) - Date.now()) / 1000), blocked];
  };
  const [seconds, nothing] = await next();
  assert.ok(seconds >= 25 && seconds <= 90 && nothing === null, `Bob's turn in ${seconds} s`);

  await db.prepare('UPDATE accounts SET daily_sent = daily_limit WHERE id = ?').run(ann.mailbox.id);
  const [tomorrow] = await next();
  assert.ok(Math.abs(Date.now() + tomorrow * 1000 - (Math.floor(Date.now() / 86400000) + 1) * 86400000) < 100000, 'its daily limit is reached');
  await db.prepare("UPDATE accounts SET status = 'paused' WHERE id = ?").run(ann.mailbox.id);
  assert.deepEqual(await next(), [null, 'paused']);
  assert.equal((await call(ann, 'GET', `/api/campaigns/${id}/summary`)).body.blocked, 'paused');
});
