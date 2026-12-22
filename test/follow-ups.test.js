const test = require('node:test');
const assert = require('node:assert/strict');
const { followUpSubject, threadHeaders, daysToSeconds } = require('../lib/followUps');

test('follow-ups without a subject reply in the same thread', () => {
  assert.equal(followUpSubject('', 'Quick question for Sam', true), 'Re: Quick question for Sam');
  assert.equal(followUpSubject('', 'Re: Quick question', true), 'Re: Quick question');
  assert.equal(followUpSubject('New angle', 'Quick question', true), 'New angle');
  assert.equal(followUpSubject('', 'Quick question', false), '');
});

test('thread headers point at the previous email', () => {
  assert.deepEqual(threadHeaders('<a@b.com>'), { 'In-Reply-To': '<a@b.com>', References: '<a@b.com>' });
  assert.deepEqual(threadHeaders(null), {});
});

test('days convert to seconds with a one-hour minimum', () => {
  assert.equal(daysToSeconds(2), 172800);
  assert.equal(daysToSeconds(0), 3600);
  assert.equal(daysToSeconds('x'), 86400);
});

test('a reply stops that prospect\'s pending follow-ups in the owner\'s active campaigns only', async () => {
  const initSqlJs = require('sql.js');
  const { stopFollowUpsForReply } = require('../lib/followUps');
  const SQL = await initSqlJs();
  const raw = new SQL.Database();
  raw.run(`CREATE TABLE campaigns (id INTEGER PRIMARY KEY, user_id INTEGER);
           CREATE TABLE campaign_recipients (campaign_id INTEGER, recipient_email TEXT, status TEXT);
           CREATE TABLE queue (id INTEGER PRIMARY KEY, campaign_id INTEGER, recipient_email TEXT, status TEXT);
           INSERT INTO campaigns VALUES (1, 7), (2, 7), (3, 7), (4, 8);
           INSERT INTO campaign_recipients VALUES (1,'pat@example.com','active'),(2,'Pat@Example.com','active'),
                                                   (3,'pat@example.com','completed'),(1,'sam@example.com','active'),
                                                   (4,'pat@example.com','active');
           INSERT INTO queue (campaign_id, recipient_email, status) VALUES
             (1,'pat@example.com','sent'),(1,'pat@example.com','pending'),(2,'Pat@Example.com','pending'),
             (1,'sam@example.com','pending'),(4,'pat@example.com','pending');`);
  const db = {
    prepare(sql) {
      return {
        all: async (...p) => { const st = raw.prepare(sql); st.bind(p); const rows = []; while (st.step()) rows.push(st.getAsObject()); st.free(); return rows; },
        run: async (...p) => { raw.run(sql, p); return {}; },
      };
    },
  };
  const q = (sql) => raw.exec(sql)[0]?.values ?? [];

  // Pat replied to account 7. Account 8 also emails Pat; its campaign keeps going.
  const stopped = await stopFollowUpsForReply(db, ' PAT@example.com ', 7);
  assert.deepEqual(stopped.sort(), [1, 2]);
  assert.deepEqual(q("SELECT campaign_id, status FROM campaign_recipients WHERE LOWER(recipient_email)='pat@example.com' ORDER BY campaign_id"),
    [[1, 'replied'], [2, 'replied'], [3, 'completed'], [4, 'active']]);
  assert.deepEqual(q("SELECT campaign_id, recipient_email, status FROM queue ORDER BY id"),
    [[1, 'pat@example.com', 'sent'], [1, 'sam@example.com', 'pending'], [4, 'pat@example.com', 'pending']]);
  assert.deepEqual(await stopFollowUpsForReply(db, '', 7), []);
  assert.deepEqual(await stopFollowUpsForReply(db, 'pat@example.com'), [], 'no owner, no change');
});
