process.env.ENABLE_SCHEDULER = 'false';
const test = require('node:test');
const assert = require('node:assert/strict');

/** Small adapter over an in-memory sql.js database, shaped like db.js. */
async function memoryDb(setupSql) {
  const initSqlJs = require('sql.js');
  const SQL = await initSqlJs();
  const raw = new SQL.Database();
  raw.run(setupSql);
  const db = {
    prepare(sql) {
      return {
        all: async (...p) => { const st = raw.prepare(sql); st.bind(p); const rows = []; while (st.step()) rows.push(st.getAsObject()); st.free(); return rows; },
        get: async (...p) => { const st = raw.prepare(sql); st.bind(p); const row = st.step() ? st.getAsObject() : undefined; st.free(); return row; },
        run: async (...p) => { raw.run(sql, p); return { changes: raw.getRowsModified() }; },
      };
    },
  };
  return { db, q: (sql) => raw.exec(sql)[0]?.values ?? [] };
}

test('daily counters reset once per UTC day, catching up after downtime', async () => {
  const { resetDailyCountersIfNewDay } = require('../scheduler');
  const { db, q } = await memoryDb(`CREATE TABLE accounts (id INTEGER PRIMARY KEY, daily_sent INTEGER, last_reset TEXT);
    INSERT INTO accounts VALUES (1, 40, '2026-12-20T23:00:00.000Z'), (2, 7, '2026-12-22T01:00:00.000Z'), (3, 5, NULL);`);
  const now = Date.parse('2026-12-22T09:00:00Z');
  assert.equal(await resetDailyCountersIfNewDay(db, now), 2);
  assert.deepEqual(q('SELECT id, daily_sent FROM accounts ORDER BY id'), [[1, 0], [2, 7], [3, 0]]);
  assert.equal(await resetDailyCountersIfNewDay(db, now + 3600000), 0); // same day: nothing
});

test('only one worker can claim a queued email', async () => {
  const { db } = await memoryDb(`CREATE TABLE queue (id INTEGER PRIMARY KEY, status TEXT); INSERT INTO queue VALUES (1, 'pending');`);
  const claim = () => db.prepare("UPDATE queue SET status = 'sending' WHERE id = ? AND status = 'pending'").run(1);
  const [a, b] = [await claim(), await claim()];
  assert.equal(a.changes, 1);
  assert.equal(b.changes, 0);
});

test('Netlify worker refuses to run without a shared Postgres database', async () => {
  const saved = { DATABASE_URL: process.env.DATABASE_URL, USE_SQLITE: process.env.USE_SQLITE, ENABLE_SCHEDULER: process.env.ENABLE_SCHEDULER };
  delete process.env.DATABASE_URL;
  process.env.ENABLE_SCHEDULER = 'true';
  try {
    const { handler } = require('../netlify/functions/worker');
    const res = await handler();
    assert.equal(res.statusCode, 200);
    assert.match(res.body, /no DATABASE_URL/);
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});
