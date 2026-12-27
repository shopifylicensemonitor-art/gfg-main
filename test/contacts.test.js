/** Contact lists: adding, a page at a time, checking in portions, taking off, and someone's history. */
process.env.USE_SQLITE = 'true';
process.env.DATABASE_URL = '';
process.env.ENABLE_SCHEDULER = 'false';
process.env.JWT_SECRET = 'contacts-test-secret';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.SQLITE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'contacts-')), 'test.db');

// A pretend address book of the internet: nobody is looked up for real.
const dns = require('node:dns').promises;
const looked = [];
dns.resolveMx = async (domain) => {
  looked.push(domain);
  if (domain === 'gone.example') throw Object.assign(new Error('no'), { code: 'ENOTFOUND' });
  return [{ exchange: 'mx.example', priority: 1 }];
};

const { getDb } = require('../db');
const { startSession } = require('../lib/sessions');

let db; let server; let base; let ann; let ben;

async function makeUser(email) {
  await db.prepare("INSERT INTO users (email, name, role) VALUES (?, 'User', 'user')").run(email);
  const user = await db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  const session = await startSession(db, user, { headers: {}, socket: {} });
  return { id: user.id, token: session.token || session };
}
async function call(who, method, url, body) {
  const res = await fetch(`${base}${url}`, { method, headers: { Authorization: `Bearer ${who.token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const page = async (who, query) => (await call(who, 'GET', `/api/contacts/list/people?${new URLSearchParams({ list: 'Shops / Lagos', ...query })}`)).body;
const LIST = encodeURIComponent('Shops / Lagos');

test.before(async () => {
  db = await getDb();
  ann = await makeUser('ann@example.com');
  ben = await makeUser('ben@example.com');
  server = require('../app').listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { if (server) await new Promise((resolve) => server.close(resolve)); });

test('people are added once, and a list is read a page at a time', async () => {
  const contacts = Array.from({ length: 230 }, (_, i) => ({ email: `p${i}@shop${i % 4}.example`, fields: { city: i === 7 ? 'Accra' : 'Lagos' } }));
  contacts.push({ email: 'P1@shop1.example' }, { email: 'nothing' }, { email: 'a@b' }, { email: 'lost@gone.example' });
  const added = await call(ann, 'POST', '/api/contacts/import-bulk', { list_name: 'Shops / Lagos', contacts });
  assert.deepEqual([added.body.added, added.body.skipped], [231, 3]);

  const first = await page(ann, { limit: 50 });
  assert.deepEqual([first.items.length, first.total, first.items[0].email], [50, 231, 'p0@shop0.example']);
  assert.deepEqual((await page(ann, { q: 'accra' })).items.map((p) => p.email), ['p7@shop3.example']);
  assert.equal((await page(ann, { q: 'city' })).total, 0, 'a column title matches nobody');
  assert.deepEqual(await page(ben, {}), { items: [], total: 0 });
});

test('a list is checked in portions, new addresses only when asked', async () => {
  const sum = { valid: 0, invalid: 0 };
  let after = 0;
  let portions = 0;
  do {
    const { body } = await call(ann, 'POST', `/api/contacts/${LIST}/verify`, { after });
    sum.valid += body.summary.valid;
    sum.invalid += body.summary.invalid;
    after = body.last;
    portions += 1;
  } while (after && portions < 9);
  assert.deepEqual([sum, portions], [{ valid: 230, invalid: 1 }, 3]);
  const [list] = (await call(ann, 'GET', '/api/contacts/lists')).body;
  assert.deepEqual(list, { list_name: 'Shops / Lagos', count: 231, valid: 230, risky: 0, invalid: 1, unchecked: 0 });
  const [bad] = (await page(ann, { status: 'invalid' })).items;
  assert.deepEqual([bad.email, bad.verify_reason], ['lost@gone.example', 'Domain does not exist']);

  await call(ann, 'POST', '/api/contacts/import-bulk', { list_name: 'Shops / Lagos', contacts: [{ email: 'new@fresh.example' }] });
  looked.length = 0;
  assert.equal((await call(ann, 'POST', `/api/contacts/${LIST}/verify`, { only: 'unchecked' })).body.summary.total, 1);
  assert.deepEqual(looked, ['fresh.example']);
  assert.equal((await call(ann, 'POST', `/api/contacts/${LIST}/verify`, { ids: [bad.id] })).body.summary.total, 1);
  assert.equal((await call(ben, 'POST', `/api/contacts/${LIST}/verify`, { ids: [bad.id] })).body.summary.total, 0, 'someone else can’t check them');
});

test('people are taken off by choice or by result, and only your own', async () => {
  const [one] = (await page(ann, { limit: 1 })).items;
  assert.equal((await call(ben, 'POST', `/api/contacts/${LIST}/remove`, { ids: [one.id] })).body.removed, 0);
  assert.equal((await call(ann, 'POST', `/api/contacts/${LIST}/remove`, {})).status, 400);
  assert.equal((await call(ann, 'POST', `/api/contacts/${LIST}/remove`, { ids: [one.id] })).body.removed, 1);
  assert.equal((await call(ann, 'POST', `/api/contacts/${LIST}/remove`, { status: 'invalid' })).body.removed, 1);
  assert.equal((await page(ann, {})).total, 230);
});

test('someone’s history has real times and only their own words, and opt-outs show', async () => {
  const campaign = Number((await db.prepare("INSERT INTO campaigns (name, subject, contact_list, user_id) VALUES ('Spring', 'Hi', 'x', ?)").run(ann.id)).lastInsertRowid);
  await db.prepare("INSERT INTO queue (campaign_id, recipient_email, status, final_subject, final_body, sent_at, user_id) VALUES (?, 'P1@Shop1.example', 'sent', 'Hello', '<p>Hi</p>', '2026-12-20 09:30:00', ?)").run(campaign, ann.id);
  await db.prepare("INSERT INTO inbox_messages (sender_email, recipient_email, subject, body_text, created_at, user_id) VALUES ('p1@shop1.example', 'ann@example.com', 'Re: Hello', ?, '2026-12-20 10:00:00', ?)")
    .run('Sounds good\n\nOn Sun, 20 Dec 2026, Ann <ann@example.com> wrote:\n> Hi', ann.id);
  const { sends, replies } = (await call(ann, 'GET', '/api/contacts/history/p1%40shop1.example')).body;
  assert.deepEqual([sends[0].sent_at, sends[0].campaign_name, sends[0].subject], ['2026-12-20T09:30:00.000Z', 'Spring', 'Hello']);
  assert.deepEqual([replies[0].text, replies[0].created_at], ['Sounds good', '2026-12-20T10:00:00.000Z']);
  assert.deepEqual((await call(ben, 'GET', '/api/contacts/history/p1%40shop1.example')).body, { sends: [], replies: [] });

  await call(ann, 'POST', '/api/suppressions', { emails: ['p1@shop1.example'] });
  assert.equal((await page(ann, { q: 'p1@' })).items[0].do_not_contact, true);
  assert.match((await call(ann, 'GET', '/api/suppressions')).body.items[0].created_at, /^\d{4}-\d\d-\d\dT.*Z$/);
});
