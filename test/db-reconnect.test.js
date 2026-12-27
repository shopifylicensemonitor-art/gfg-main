const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

/** Loads db.js as on Netlify, with a pretend Postgres whose first `failures` connections time out. */
function loadLiveDb(failures) {
  const state = { pools: 0, closed: 0 };
  class Pool extends EventEmitter {
    constructor() {
      super();
      this.broken = ++state.pools <= failures;
      state.last = this;
    }
    async query(sql) {
      if (this.broken) throw new Error('Connection terminated due to connection timeout');
      return { rows: /ownership_migrated/.test(sql) ? [{ value: 'done' }] : [], rowCount: 0 };
    }
    async end() { state.closed++; }
  }
  const pg = require.resolve('pg');
  require.cache[pg] = { id: pg, filename: pg, loaded: true, exports: { Pool } };
  process.env.DATABASE_URL = 'postgresql://db.example.com:5432/db';
  process.env.USE_SQLITE = 'false';
  process.env.NETLIFY = 'true';
  delete process.env.ALLOW_SQLITE_IN_PRODUCTION;
  delete require.cache[require.resolve('../db')];
  return { db: require('../db'), state };
}

test('live: one connection timeout does not fail the request', async () => {
  const { db, state } = loadLiveDb(1);
  assert.equal((await db.getDb())._isPg, true);
  assert.equal(state.closed, 1, 'the failed pool is closed');
});

test('live: a server that could not connect recovers on the next request', async () => {
  const { db } = loadLiveDb(2);
  await assert.rejects(db.getDb(), /could not be reached: Connection terminated/);
  const adapter = await db.getDb();
  assert.equal(adapter._isPg, true);
  assert.equal(await db.getDb(), adapter, 'and then keeps that connection');
});

test('live: a dropped idle connection does not stop the server', async () => {
  const { db, state } = loadLiveDb(0);
  await db.getDb();
  assert.doesNotThrow(() => state.last.emit('error', new Error('terminated')));
});
