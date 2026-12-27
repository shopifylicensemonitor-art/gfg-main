/**
 * What the Privacy page promises (gfg-main/src/pages/Privacy.tsx). If one of
 * these has to change, that page has to change with it.
 *
 * Google is played by a stand-in and emails go to a pretend mail server, so
 * nothing here contacts anyone.
 */
process.env.USE_SQLITE = 'true';
process.env.DATABASE_URL = '';
process.env.ENABLE_SCHEDULER = 'false';
process.env.JWT_SECRET = 'privacy-test-secret';
process.env.AI_ENCRYPTION_KEY = ''; // set in .env or not, start without it
process.env.ADMIN_EMAIL = 'boss@example.com';
process.env.GOOGLE_CLIENT_ID = 'test';
process.env.GOOGLE_CLIENT_SECRET = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

// The stand-in for Google, in place before the routes load.
const { google } = require('../lib/google');
const GMAIL_BOX = 'gmail-box@example.com';
const HOUR = 3600 * 1000;
const fakeGoogle = { usedKeys: [], givesRefreshToken: true, unread: [], read: [], opened: [] };
require('../lib/googleOAuth').createOAuth2Client = () => ({
  setCredentials(c) { this.credentials = c; },
  generateAuthUrl: ({ state }) => `https://google.example/?state=${encodeURIComponent(state)}`,
  getToken: async () => ({ tokens: { access_token: 'ya29.first', refresh_token: fakeGoogle.givesRefreshToken ? '1//refresh' : undefined, expiry_date: Date.now() + HOUR } }),
  async refreshAccessToken() {
    fakeGoogle.usedKeys.push(this.credentials.refresh_token);
    return { credentials: { access_token: 'ya29.renewed', expiry_date: Date.now() + HOUR } };
  },
});
google.oauth2 = () => ({ userinfo: { get: async () => ({ data: { email: GMAIL_BOX } }) } });
google.gmail = () => ({
  users: {
    messages: {
      list: async ({ q }) => {
        const found = q.includes('is:unread') ? fakeGoogle.unread : [...fakeGoogle.unread, ...fakeGoogle.read];
        return { data: { messages: found.map((m) => ({ id: m.id, threadId: m.threadId })) } };
      },
      get: async ({ id }) => {
        fakeGoogle.opened.push(id);
        return { data: [...fakeGoogle.unread, ...fakeGoogle.read].find((m) => m.id === id) };
      },
    },
  },
});

const { getDb } = require('../db');
const { startSession } = require('../lib/sessions');
const { homeData } = require('../lib/dashboard');
const { encrypt, decrypt, encryptSavedSecrets } = require('../lib/secrets');
const pretendMailServer = require('./helpers/pretendMailServer');

let db;
let mail;
let server;
let base;
let next = 1;

async function insert(table, row) {
  const cols = Object.keys(row);
  const r = await db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...Object.values(row));
  return Number(r.lastInsertRowid);
}

async function makeUser(email = `user${next++}@example.com`) {
  await db.prepare("INSERT INTO users (email, name, role) VALUES (?, 'User', 'user') ON CONFLICT (email) DO NOTHING").run(email);
  const { id } = await db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  const { token } = await startSession(db, { id }, { headers: {} });
  return { id, email, token };
}

async function call(who, method, url, body) {
  const res = await fetch(`${base}${url}`, {
    method,
    headers: { Authorization: `Bearer ${who.token}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, text, body: /^[{[]/.test(text) ? JSON.parse(text) : null };
}

const makeMailbox = (userId, extra = {}) => insert('accounts', {
  email: `box${next++}@sender.example`, type: 'smtp', status: 'active', daily_sent: 0, daily_limit: 50, ramp_enabled: 0,
  smtp_host: '127.0.0.1', smtp_port: mail.port, smtp_secure: 0, smtp_user: 'test', smtp_pass: 'test', user_id: userId, ...extra,
});

/** A sending campaign with one email that is due from this mailbox. */
async function dueEmail(userId, mailboxId, extra = {}) {
  const campaignId = await insert('campaigns', {
    name: `Campaign ${next++}`, subject: 'Hello', body_html: '<p>Hello</p>', contact_list: 'leads', status: 'sending', start_time: '00:00', end_time: '23:59', user_id: userId,
  });
  const id = await insert('queue', {
    campaign_id: campaignId, account_id: mailboxId, recipient_email: `lead${next++}@lead.example`, status: 'pending', scheduled_at: new Date(Date.now() - 60000).toISOString(), user_id: userId, ...extra,
  });
  return { id, campaignId };
}

const tableNames = async () => (await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()).map((t) => t.name);

/** Every row of every table, as one text. */
async function wholeDatabase() {
  const all = {};
  for (const name of await tableNames()) all[name] = await db.prepare(`SELECT * FROM ${name}`).all();
  return JSON.stringify(all);
}

test.before(async () => {
  db = await getDb();
  mail = await pretendMailServer();
  server = require('../app').listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((ok) => server.close(ok));
  await mail.close();
});

test('a mailbox password is encrypted in the database, and still opens the mailbox', async () => {
  const user = await makeUser();
  const password = 'correct horse battery staple';
  const saved = await call(user, 'POST', '/api/accounts/smtp', {
    email: 'smtp-box@example.com', smtp_host: '127.0.0.1', smtp_port: mail.port, smtp_secure: 0, smtp_user: 'me', smtp_pass: password,
  });
  assert.equal(saved.status, 200, saved.text);

  const row = await db.prepare("SELECT * FROM accounts WHERE email = 'smtp-box@example.com'").get();
  assert.match(row.smtp_pass, /^ENC:/);
  assert.ok(!(await wholeDatabase()).includes(password), 'the password is nowhere in the database');

  mail.logins.length = 0;
  const sent = await call(user, 'POST', `/api/accounts/${row.id}/test`, { to: user.email });
  assert.equal(sent.status, 200, sent.text);
  assert.deepEqual(mail.logins, [{ user: 'me', pass: password }], 'the mail server gets the real password');
});

test('the keys Google gives us are encrypted, also after they are renewed', async () => {
  const user = await makeUser();
  const connect = async () => {
    const { body } = await call(user, 'POST', '/api/accounts/auth-url');
    const state = new URL(body.url).searchParams.get('state');
    const res = await fetch(`${base}/api/accounts/callback?code=x&state=${encodeURIComponent(state)}`);
    assert.equal(res.status, 200);
    return db.prepare('SELECT * FROM accounts WHERE email = ?').get(GMAIL_BOX);
  };
  const encrypted = (row) => { for (const c of ['access_token', 'refresh_token']) assert.match(row[c], /^ENC:/, c); };
  const { ensureFreshToken } = require('../routes/accounts');

  const first = await connect();
  encrypted(first);
  assert.equal(await ensureFreshToken(first), 'ya29.first');

  // An hour later the short-lived key has run out and the long-lived one gets a new one.
  assert.equal(await ensureFreshToken({ ...first, token_expiry: Date.now() - 1 }), 'ya29.renewed');
  assert.deepEqual(fakeGoogle.usedKeys, ['1//refresh']);
  const renewed = await db.prepare('SELECT * FROM accounts WHERE id = ?').get(first.id);
  encrypted(renewed);
  assert.equal(decrypt(renewed.access_token), 'ya29.renewed');

  // Google doesn't always send the long-lived key again when you reconnect.
  fakeGoogle.givesRefreshToken = false;
  assert.equal(decrypt((await connect()).refresh_token), '1//refresh');
  assert.ok(!/ya29\.|1\/\/refresh/.test(await wholeDatabase()));
});

test('an AI key is encrypted, and never shown in full again', async () => {
  const boss = await makeUser('boss@example.com'); // only admins may use an address on this computer
  const save = (apiKey) => call(boss, 'POST', '/api/ai/config', { provider: 'custom', apiKey, baseUrl: 'http://127.0.0.1:9/v1', model: 'm' });
  assert.equal((await call(boss, 'POST', '/api/ai/config', { provider: 'openrouter', apiKey: '   ', model: 'm' })).status, 422);
  const saved = await save(' sk-secret-ai-key-1234 ');
  assert.equal(saved.status, 200, saved.text);

  const row = await db.prepare('SELECT api_key_encrypted FROM ai_config WHERE user_id = ?').get(boss.id);
  assert.equal(decrypt(row.api_key_encrypted), 'sk-secret-ai-key-1234');
  assert.ok(!(await wholeDatabase()).includes('sk-secret-ai-key'));
  const shown = await call(boss, 'GET', '/api/ai/config');
  assert.deepEqual([shown.body.configured, shown.body.maskedApiKey], [true, 'sk-s...1234']);
});

test('keys saved before encryption are encrypted at the next start, and leave no trace in the file', (t) => {
  const file = path.join(os.tmpdir(), `peakx-keys-${process.pid}.db`);
  t.after(() => { for (const f of [file, `${file}.bak`]) fs.rmSync(f, { force: true }); });
  /** Start the database the way the server does, run some code, stop. */
  const start = (code) => JSON.parse(execFileSync(process.execPath, ['-e', `
    require('./db').getDb().then(async (db) => { const out = await (async () => { ${code} })(); await db.close(); console.log('\\n' + JSON.stringify(out || null)); });
  `], { cwd: path.join(__dirname, '..'), env: { ...process.env, SQLITE_PATH: file }, encoding: 'utf8' }).trim().split('\n').pop());

  // An AI key as older versions saved it: encrypted, without naming the secret.
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', crypto.createHash('sha256').update(process.env.JWT_SECRET).digest(), iv);
  const data = Buffer.concat([cipher.update('old-ai-key'), cipher.final()]);
  const oldAiKey = ['ENC', iv.toString('hex'), cipher.getAuthTag().toString('hex'), data.toString('hex')].join(':');

  const plain = ['plain-access-key', 'plain-refresh-key', 'plain-mailbox-password', 'plain-ai-key'];
  start(`
    await db.prepare("INSERT INTO accounts (email, access_token, refresh_token) VALUES ('a@example.com', '${plain[0]}', '${plain[1]}')").run();
    await db.prepare("INSERT INTO accounts (email, smtp_pass) VALUES ('b@example.com', '${plain[2]}')").run();
    for (const key of ['${plain[3]}', '${oldAiKey}']) await db.prepare("INSERT INTO ai_config (provider, api_key_encrypted, base_url, model) VALUES ('x', ?, 'https://ai.example', 'm')").run(key);
  `);
  const traces = (f) => plain.filter((p) => fs.readFileSync(f).includes(p));
  assert.deepEqual(traces(file), plain, 'they start out readable');

  const read = `return {
    a: await db.prepare("SELECT access_token, refresh_token, smtp_pass FROM accounts WHERE email = 'a@example.com'").get(),
    b: await db.prepare("SELECT access_token, refresh_token, smtp_pass FROM accounts WHERE email = 'b@example.com'").get(),
    ai: (await db.prepare('SELECT api_key_encrypted FROM ai_config ORDER BY id').all()).map((r) => r.api_key_encrypted),
  };`;
  const now = start(read);
  assert.deepEqual([now.a.access_token, now.a.refresh_token, now.a.smtp_pass].map((v) => v && decrypt(v)), [plain[0], plain[1], null]);
  assert.deepEqual([now.b.access_token, now.b.refresh_token, now.b.smtp_pass].map((v) => v && decrypt(v)), [null, null, plain[2]]);
  assert.deepEqual(now.ai.map(decrypt), [plain[3], 'old-ai-key']);
  assert.notEqual(now.ai[1], oldAiKey, 'older AI keys now name their secret too');
  assert.deepEqual([traces(file), traces(`${file}.bak`)], [[], []], 'nothing readable is left in the file or its backup copy');
  assert.deepEqual(start(read), now, 'the next start changes nothing');
});

test('a new AI_ENCRYPTION_KEY takes over, so JWT_SECRET can be changed afterwards', async (t) => {
  const { JWT_SECRET } = process.env;
  t.after(() => { process.env.JWT_SECRET = JWT_SECRET; process.env.AI_ENCRYPTION_KEY = ''; });
  const user = await makeUser();
  const id = await makeMailbox(user.id, { smtp_pass: encrypt('mailbox password') });
  const saved = async () => (await db.prepare('SELECT smtp_pass FROM accounts WHERE id = ?').get(id)).smtp_pass;

  process.env.AI_ENCRYPTION_KEY = 'a new secret';
  assert.equal(decrypt(await saved()), 'mailbox password', 'readable straight away');
  assert.ok(await encryptSavedSecrets(db) > 0);
  assert.equal(await encryptSavedSecrets(db), 0, 'once is enough');

  process.env.JWT_SECRET = 'changed as well';
  assert.equal(decrypt(await saved()), 'mailbox password');
  process.env.AI_ENCRYPTION_KEY = 'lost and replaced';
  const locked = await saved();
  assert.throws(() => decrypt(locked), /different/, 'refused, not returned as it is');
  await encryptSavedSecrets(db);
  assert.equal(await saved(), locked, 'and left alone, in case the old secret comes back');
});

test('a mailbox whose key can no longer be read asks to be connected again', async (t) => {
  const { processNextItem } = require('../scheduler');
  const user = await makeUser();
  process.env.AI_ENCRYPTION_KEY = 'a secret that gets lost';
  const id = await makeMailbox(user.id, { smtp_pass: encrypt('mailbox password') });
  process.env.AI_ENCRYPTION_KEY = '';
  t.after(() => db.prepare('DELETE FROM accounts WHERE id = ?').run(id));
  await dueEmail(user.id, id);

  mail.received.length = 0;
  const run = await processNextItem({ userId: user.id });
  assert.deepEqual([run.sent, run.failed, mail.received.length], [0, 1, 0]);
  assert.match(run.error, /connect this mailbox again/i);
  const { senders } = await homeData(db, user.id);
  assert.equal(senders[0].problem, 'signin', 'the Dashboard says so too');
});

test('removing a mailbox deletes its keys, even when emails were sent from it', async () => {
  const { processNextItem } = require('../scheduler');
  const user = await makeUser();
  const id = await makeMailbox(user.id);
  const sent = await dueEmail(user.id, id, { status: 'sent', sent_at: new Date().toISOString() });
  const waiting = await dueEmail(user.id, id);

  // The live database (Postgres) refuses to delete a mailbox that emails still
  // point to. SQLite does the same once it is told to check.
  await db.exec('PRAGMA foreign_keys = ON');
  await assert.rejects(db.prepare('DELETE FROM accounts WHERE id = ?').run(id), /FOREIGN KEY/);
  const res = await call(user, 'DELETE', `/api/accounts/${id}`);
  await db.exec('PRAGMA foreign_keys = OFF');

  assert.equal(res.status, 200, res.text);
  assert.equal(await db.prepare('SELECT id FROM accounts WHERE id = ?').get(id), undefined);
  const statusOf = async (item) => (await db.prepare('SELECT status, error FROM queue WHERE id = ?').get(item.id));
  assert.equal((await statusOf(sent)).status, 'sent', 'what was sent stays in the history');
  await processNextItem({ userId: user.id });
  assert.deepEqual(await statusOf(waiting), { status: 'failed', error: 'The mailbox was removed' });
});

test('removing a mailbox while an email leaves through it loses nothing', async (t) => {
  const { processNextItem } = require('../scheduler');
  const user = await makeUser();
  const id = await makeMailbox(user.id);
  const { id: emailId, campaignId } = await dueEmail(user.id, id);
  const { recipient_email: lead } = await db.prepare('SELECT recipient_email FROM queue WHERE id = ?').get(emailId);
  await insert('campaign_recipients', { campaign_id: campaignId, recipient_email: lead });
  await insert('campaign_steps', { campaign_id: campaignId, step_number: 2, subject: '', body_html: '<p>Any thoughts?</p>', delay_seconds: 3600 });

  await db.exec('PRAGMA foreign_keys = ON');
  let removed;
  mail.beforeAccept = async () => { removed = await call(user, 'DELETE', `/api/accounts/${id}`); };
  t.after(() => { mail.beforeAccept = null; });
  const run = await processNextItem({ userId: user.id });
  await db.exec('PRAGMA foreign_keys = OFF');

  assert.equal(removed.status, 200, removed.text);
  assert.deepEqual([run.sent, run.failed, run.error], [1, 0, null]);
  const emails = await db.prepare('SELECT status, account_id FROM queue WHERE campaign_id = ? ORDER BY id').all(campaignId);
  assert.deepEqual(emails, [{ status: 'sent', account_id: null }, { status: 'pending', account_id: null }]);
});

test('from the inbox, only messages from people you know are kept', async () => {
  const { syncInboxes } = require('../routes/inbox');
  const user = await makeUser();
  await makeMailbox(user.id, { email: `gmail${next++}@example.com`, type: 'oauth', access_token: encrypt('ya29.x'), token_expiry: Date.now() + HOUR });
  await insert('contacts', { list_name: 'leads', email: 'Known@Lead.example', user_id: user.id });
  const message = (id, from, text) => ({
    id, threadId: `thread-${id}`,
    payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: from }, { name: 'Subject', value: `About ${text}` }], body: { data: Buffer.from(text).toString('base64url') } },
  });
  fakeGoogle.unread = [
    message('m1', 'Known Lead <known@lead.example>', 'sounds good'),
    message('m2', 'My Bank <bank@private.example>', 'your-private-balance'),
  ];

  const result = await syncInboxes({ userId: user.id });
  assert.deepEqual([result.newMessages, result.skippedUnknown, result.failures], [1, 1, []]);
  const everything = await wholeDatabase();
  assert.ok(everything.includes('sounds good'));
  assert.ok(!/bank@private\.example|your-private-balance/.test(everything), 'nothing of the other message is saved anywhere');
});

test('an answer to an email you sent is found when it was already read or comes from another address', async () => {
  const { syncInboxes } = require('../routes/inbox');
  const user = await makeUser();
  const box = await makeMailbox(user.id, { email: `gmail${next++}@example.com`, type: 'oauth', access_token: encrypt('ya29.x'), token_expiry: Date.now() + HOUR });
  const emailed = async (email, thread) => {
    const { campaignId } = await dueEmail(user.id, box, { recipient_email: email, status: 'sent', thread_id: thread });
    await insert('campaign_recipients', { campaign_id: campaignId, recipient_email: email });
    await insert('queue', { campaign_id: campaignId, account_id: box, recipient_email: email, status: 'pending', user_id: user.id });
    return async () => [
      (await db.prepare('SELECT status FROM campaign_recipients WHERE campaign_id = ?').get(campaignId)).status,
      (await db.prepare("SELECT COUNT(*) AS n FROM queue WHERE campaign_id = ? AND status = 'pending'").get(campaignId)).n,
    ];
  };
  const opened = await emailed('opened@lead.example', 't-read');
  const dots = await emailed('some.one@gmail.com', 't-dots');
  const boss = await emailed('info@shop.example', 't-boss');
  const gone = await emailed('gone@lead.example', 't-gone');
  const message = (id, threadId, from, text) => ({
    id, threadId, payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: from }, { name: 'Subject', value: 'Re: Hello' }], body: { data: Buffer.from(text).toString('base64url') } },
  });
  fakeGoogle.unread = [
    message('a2', 'elsewhere', 'Someone <someone@gmail.com>', 'from the undotted address'),
    message('a3', 't-boss', 'owner@private.example', 'I answer for the shop'),
    message('a4', 't-gone', 'Mail Delivery Subsystem <mailer-daemon@googlemail.com>', 'Address not found'),
  ];
  fakeGoogle.read = [
    message('a1', 't-read', 'opened@lead.example', 'already read in Gmail'),
    message('a5', 'private', 'friend@private.example', 'a read private email'),
  ];
  fakeGoogle.opened = [];
  try {
    const result = await syncInboxes({ userId: user.id });
    assert.deepEqual([result.newMessages, result.failures], [3, []]);
    const saved = await db.prepare('SELECT sender_email FROM inbox_messages WHERE user_id = ? ORDER BY sender_email').all(user.id);
    assert.deepEqual(saved.map((m) => m.sender_email), ['opened@lead.example', 'owner@private.example', 'some.one@gmail.com']);
    assert.ok(!fakeGoogle.opened.includes('a5'), 'other mail you have read is never opened');
    const download = await call(user, 'GET', '/api/me/export');
    assert.ok(download.text.includes('already read in Gmail'), 'replies are in the data download');
    for (const person of [opened, dots, boss]) assert.deepEqual(await person(), ['replied', 0]);
    assert.deepEqual(await gone(), ['active', 1], 'a bounce is not a reply');

    fakeGoogle.opened = [];
    assert.equal((await syncInboxes({ userId: user.id })).newMessages, 0);
    assert.deepEqual(fakeGoogle.opened, ['a4'], 'saved answers are not opened again');
  } finally {
    fakeGoogle.read = [];
  }
});

test('the Unsubscribe button of a mail app stops all emails from that customer, and only theirs', async () => {
  const { syncInboxes } = require('../routes/inbox');
  const lead = 'had-enough@lead.example';
  const curious = 'curious@lead.example';
  const [user, other] = [await makeUser(), await makeUser()];
  const box = await makeMailbox(user.id, { email: `gmail${next++}@example.com`, type: 'oauth', access_token: encrypt('ya29.x'), token_expiry: Date.now() + HOUR });
  const got = await dueEmail(user.id, box, { recipient_email: lead, status: 'sent' });
  await insert('campaign_recipients', { campaign_id: got.campaignId, recipient_email: lead });
  await dueEmail(user.id, box, { recipient_email: lead }); // waiting in another campaign
  await dueEmail(user.id, box, { recipient_email: curious });
  await dueEmail(other.id, await makeMailbox(other.id), { recipient_email: lead });

  // Without a one-click link, mail apps send an email with this subject instead.
  const message = (id, from, subject, text) => ({
    id, threadId: id, payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: from }, { name: 'Subject', value: subject }], body: { data: Buffer.from(text).toString('base64url') } },
  });
  fakeGoogle.unread = [
    message('u1', `Had Enough <${lead}>`, 'Unsubscribe', 'This message was automatically generated.'),
    message('u2', curious, 'Re: Hello', 'Tell me more!\n> To unsubscribe, reply to this email.'),
  ];
  await syncInboxes({ userId: user.id });

  assert.deepEqual(await db.prepare('SELECT user_id, email FROM suppressions WHERE email IN (?, ?)').all(lead, curious), [{ user_id: user.id, email: lead }]);
  const waiting = async (who, email) => (await db.prepare("SELECT COUNT(*) AS n FROM queue WHERE user_id = ? AND recipient_email = ? AND status = 'pending'").get(who.id, email)).n;
  assert.equal(await waiting(user, lead), 0, 'nothing more goes out to them, from any campaign');
  assert.equal(await waiting(other, lead), 1, 'other customers\' emails are not affected');
  assert.equal((await db.prepare('SELECT status FROM campaign_recipients WHERE campaign_id = ?').get(got.campaignId)).status, 'unsubscribed');
});

test('links pass through our server only if the reader can reach it', async (t) => {
  const { processNextItem } = require('../scheduler');
  const { TRACKING_BASE_URL } = process.env;
  t.after(() => { if (TRACKING_BASE_URL === undefined) delete process.env.TRACKING_BASE_URL; else process.env.TRACKING_BASE_URL = TRACKING_BASE_URL; });
  const user = await makeUser();
  const sentWith = async (address) => {
    process.env.TRACKING_BASE_URL = address;
    const { id, campaignId } = await dueEmail(user.id, await makeMailbox(user.id));
    await db.prepare('UPDATE campaigns SET body_html = ? WHERE id = ?').run('<p>See <a href="https://shop.example/offer">our offer</a></p>', campaignId);
    const run = await processNextItem({ userId: user.id });
    assert.deepEqual([run.sent, run.error], [1, null]);
    return { id, body: (await db.prepare('SELECT final_body FROM queue WHERE id = ?').get(id)).final_body };
  };

  for (const address of ['', 'http://localhost:3123', 'http://127.0.0.1:3000', 'http://192.168.1.20:3000', 'not an address']) {
    assert.equal((await sentWith(address)).body, '<p>See <a href="https://shop.example/offer">our offer</a></p>', address || 'no address');
  }
  const { id, body } = await sentWith('https://app.example.com/');
  assert.ok(body.includes(`href="https://app.example.com/api/track/click/${id}?url=https%3A%2F%2Fshop.example%2Foffer"`), body);
  assert.ok(body.includes(`src="https://app.example.com/api/track/open/${id}"`), body);
});

test('deleting your account leaves nothing of yours behind, in any table', async () => {
  const gone = await makeUser();
  // One row in every table that belongs to a customer, also ones added later.
  for (const table of await tableNames()) {
    const columns = await db.prepare(`PRAGMA table_info(${table})`).all();
    if (!columns.some((c) => c.name === 'user_id')) continue;
    const row = {};
    for (const c of columns) {
      if (c.name === 'user_id') row.user_id = gone.id;
      else if (/TEXT/i.test(c.type)) row[c.name] = `leftover-${table}-${c.name}`;
      else if (c.notnull && c.dflt_value === null && !c.pk) row[c.name] = 1;
    }
    await insert(table, row);
  }
  const { id: campaignId } = await db.prepare('SELECT id FROM campaigns WHERE user_id = ?').get(gone.id);
  await insert('campaign_recipients', { campaign_id: campaignId, recipient_email: 'leftover-recipient' });
  await insert('campaign_steps', { campaign_id: campaignId, step_number: 2, subject: 'leftover-step' });
  assert.ok((await wholeDatabase()).match(/leftover-/g).length > 40);

  const res = await call(gone, 'DELETE', '/api/me', { confirm_email: gone.email });
  assert.equal(res.status, 200, res.text);
  const everything = await wholeDatabase();
  assert.deepEqual([...new Set(everything.match(/leftover-[a-z_-]+/g) || [])], []);
  assert.ok(!everything.includes(gone.email));
});

test('a reply shows when it came and what they wrote, an out-of-office note stops nothing, and an answer goes out from the same mailbox', async () => {
  const { syncInboxes } = require('../routes/inbox');
  const user = await makeUser();
  const box = await makeMailbox(user.id, { email: `gmail${next++}@example.com`, type: 'oauth', access_token: encrypt('ya29.x'), token_expiry: Date.now() + HOUR });
  const other = await makeMailbox(user.id);
  await insert('contacts', { list_name: 'Shops', email: 'maya@lead.example', fields: JSON.stringify({ first_name: 'Maya', store_name: 'Harbor Café' }), user_id: user.id });
  const waiting = {};
  for (const [email, thread] of [['maya@lead.example', 't-maya'], ['away@lead.example', 't-away']]) {
    const { campaignId } = await dueEmail(user.id, box, { recipient_email: email, status: 'sent', thread_id: thread });
    await insert('campaign_recipients', { campaign_id: campaignId, recipient_email: email });
    await insert('queue', { campaign_id: campaignId, account_id: box, recipient_email: email, status: 'pending', user_id: user.id });
    waiting[email] = async () => Number((await db.prepare("SELECT COUNT(*) AS n FROM queue WHERE campaign_id = ? AND status = 'pending'").get(campaignId)).n);
  }
  const message = (id, threadId, from, subject, text, more = []) => ({
    id, threadId, internalDate: String(Date.UTC(2026, 11, 20, 9, 30)),
    payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: from }, { name: 'Subject', value: subject }, ...more], body: { data: Buffer.from(text).toString('base64url') } },
  });
  fakeGoogle.unread = [
    message('r1', 't-maya', 'Maya <maya@lead.example>', 'Re: Hello', 'Thanks, noted.\n\nOn Fri, 18 Dec 2026, Ada <ada@example.com> wrote:\n> Interested in a call? Or unsubscribe.'),
    message('r2', 't-away', 'away@lead.example', 'Automatic reply: Hello', 'Back on Monday.', [{ name: 'Auto-Submitted', value: 'auto-replied' }]),
  ];
  // Saved by an older version, with the wrong label.
  await insert('inbox_messages', { account_id: box, sender_email: 'old@lead.example', recipient_email: 'x@example.com', subject: 'Re: Hi', body_text: 'Fine by me.\n\nOn Fri, 18 Dec 2026, Ada <ada@example.com> wrote:\n> unsubscribe', sentiment: 'unsubscribe', message_id: 'old-1', created_at: '2026-12-01 10:00:00', user_id: user.id });
  try {
    assert.equal((await syncInboxes({ userId: user.id })).newMessages, 2);
  } finally {
    fakeGoogle.unread = [];
  }
  assert.equal(await waiting['maya@lead.example'](), 0);
  assert.equal(await waiting['away@lead.example'](), 1, 'follow-ups go on after an out-of-office note');

  const list = (await call(user, 'GET', '/api/inbox')).body;
  assert.deepEqual(list.map((m) => [m.sender_email, m.sentiment, m.snippet, m.created_at]), [
    ['away@lead.example', 'out_of_office', 'Back on Monday.', '2026-12-20T09:30:00.000Z'],
    ['maya@lead.example', 'neutral', 'Thanks, noted.', '2026-12-20T09:30:00.000Z'],
    ['old@lead.example', 'neutral', 'Fine by me.', '2026-12-01T10:00:00.000Z'],
  ]);
  assert.deepEqual((await call(user, 'GET', '/api/inbox?q=harbor')).body.map((m) => m.sender_email), ['maya@lead.example']);
  assert.deepEqual((await call(user, 'GET', '/api/inbox?q=store_name')).body, [], 'a column title is not a name');
  assert.deepEqual((await call(user, 'GET', '/api/inbox/summary')).body, { all: 3, unread: 3, kinds: { neutral: 2, out_of_office: 1 }, can_receive: true });

  const id = list[1].id;
  const one = (await call(user, 'GET', `/api/inbox/${id}`)).body;
  assert.equal(one.text, 'Thanks, noted.');
  assert.match(one.quoted, /^On Fri/);
  assert.deepEqual([one.contact_fields.first_name, one.reply_problem, one.do_not_contact], ['Maya', null, false]);
  assert.ok(one.campaign.id);

  await call(user, 'POST', `/api/inbox/${id}/read`, {});
  await call(user, 'POST', `/api/inbox/${id}/read`, { is_read: false });
  assert.equal((await call(user, 'GET', '/api/inbox/summary')).body.unread, 3);

  // Its mailbox is paused: it says so, and doesn't use the other one.
  await db.prepare("UPDATE accounts SET status = 'paused' WHERE id = ?").run(box);
  const refused = await call(user, 'POST', `/api/inbox/${id}/reply`, { replyBody: 'Hi Maya' });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /can’t send right now/);
  // Its mailbox is gone: the page names the one that takes over.
  await db.prepare('UPDATE inbox_messages SET account_id = NULL WHERE id = ?').run(id);
  const { reply_from } = (await call(user, 'GET', `/api/inbox/${id}`)).body;
  assert.equal(reply_from, (await db.prepare('SELECT email FROM accounts WHERE id = ?').get(other)).email);
  assert.equal((await call(user, 'POST', `/api/inbox/${id}/reply`, { replyBody: 'Hi Maya' })).status, 200);
  const after = (await call(user, 'GET', `/api/inbox/${id}`)).body;
  assert.equal(after.reply_text, 'Hi Maya');
  assert.ok(after.replied_at && after.is_read);
  const stranger = await makeUser();
  assert.equal((await call(stranger, 'GET', `/api/inbox/${id}`)).status, 404);
});
