const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

/**
 * Loads db.js as on Netlify, with a pretend Postgres. `store` is what the
 * database keeps between servers; the first `failures` connections time out.
 */
function loadLiveDb({ failures = 0, store = {}, failOn = null } = {}) {
  store.settings ??= { ownership_migrated: 'done' };
  const state = { pools: 0, closed: 0, queries: [], store };
  class Pool extends EventEmitter {
    constructor() {
      super();
      this.broken = ++state.pools <= failures;
      state.last = this;
    }
    async query(sql, params = []) {
      state.queries.push(sql);
      if (this.broken) throw new Error('Connection terminated due to connection timeout');
      if (failOn && failOn.test(sql)) throw new Error('canceling statement due to lock timeout');
      if (/CREATE TABLE IF NOT EXISTS settings/.test(sql)) store.tables = true;
      if (/\bsettings\b/.test(sql) && !store.tables) throw Object.assign(new Error('relation "settings" does not exist'), { code: '42P01' });
      const saved = sql.match(/INSERT INTO settings \(key, value\) VALUES \('(\w+)'/);
      if (saved) store.settings[saved[1]] = params[0];
      if (/^SELECT (key, )?value FROM settings/.test(sql)) {
        const rows = Object.entries(store.settings).filter(([key]) => sql.includes(`'${key}'`)).map(([key, value]) => ({ key, value }));
        return { rows, rowCount: rows.length };
      }
      return { rows: [], rowCount: 0 };
    }
    async end() { state.closed++; }
  }
  const pg = require.resolve('pg');
  require.cache[pg] = { id: pg, filename: pg, loaded: true, exports: { Pool } };
  process.env.DATABASE_URL = 'postgresql://db.example.com:5432/db';
  process.env.USE_SQLITE = 'false';
  process.env.NETLIFY = 'true';
  process.env.AI_ENCRYPTION_KEY = 'first-test-key';
  process.env.ADMIN_EMAIL = '';
  delete process.env.ALLOW_SQLITE_IN_PRODUCTION;
  delete require.cache[require.resolve('../db')];
  return { db: require('../db'), state };
}
const setups = (state) => state.queries.filter((sql) => /CREATE TABLE/.test(sql)).length;

test('live: one connection timeout does not fail the request', async () => {
  const { db, state } = loadLiveDb({ failures: 1 });
  assert.equal((await db.getDb())._isPg, true);
  assert.equal(state.closed, 1, 'the failed pool is closed');
});

test('live: a server that could not connect recovers on the next request', async () => {
  const { db } = loadLiveDb({ failures: 2 });
  await assert.rejects(db.getDb(), /could not be reached: Connection terminated/);
  const adapter = await db.getDb();
  assert.equal(adapter._isPg, true);
  assert.equal(await db.getDb(), adapter, 'and then keeps that connection');
});

test('live: a dropped idle connection does not stop the server', async () => {
  const { db, state } = loadLiveDb();
  await db.getDb();
  assert.doesNotThrow(() => state.last.emit('error', new Error('terminated')));
});

test('live: the tables are set up once, then a new server asks one question', async () => {
  const store = {};
  const first = loadLiveDb({ store });
  await first.db.getDb();
  assert.ok(setups(first.state) > 0, 'a new database gets its tables');

  const second = loadLiveDb({ store });
  await second.db.getDb();
  assert.equal(second.state.queries.length, 1, `was ${first.state.queries.length} for the first server`);
});

test('live: a new encryption key or an older version runs the setup again', async () => {
  const store = {};
  await loadLiveDb({ store }).db.getDb();

  const newKey = loadLiveDb({ store });
  process.env.AI_ENCRYPTION_KEY = 'second-test-key';
  delete require.cache[require.resolve('../db')];
  newKey.state.queries.length = 0;
  await require('../db').getDb();
  assert.ok(setups(newKey.state) > 0, 'new key');

  store.settings.db_setup_version = 'older';
  const newTables = loadLiveDb({ store });
  await newTables.db.getDb();
  assert.ok(setups(newTables.state) > 0, 'older version');
});

test('live: after a failed setup step the next server tries again', async () => {
  const store = {};
  await loadLiveDb({ store, failOn: /ADD COLUMN IF NOT EXISTS thread_id/ }).db.getDb();
  assert.equal(store.settings.db_setup_version, undefined);

  const next = loadLiveDb({ store });
  await next.db.getDb();
  assert.ok(setups(next.state) > 0);
  assert.ok(store.settings.db_setup_version);
});

test('live: older data still gets its owner once an admin address is set', async () => {
  const store = { settings: {} };
  await loadLiveDb({ store }).db.getDb();
  const next = loadLiveDb({ store });
  await next.db.getDb();
  assert.equal(setups(next.state), 0);
  assert.ok(next.state.queries.some((sql) => /ADMIN_EMAIL/.test(sql)), 'looks for the admin address');
});
