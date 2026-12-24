const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('saves to disk take turns, and the last one has everything', async (t) => {
  const file = path.join(os.tmpdir(), `peakx-saving-${process.pid}.db`);
  Object.assign(process.env, { USE_SQLITE: 'true', DATABASE_URL: '', SQLITE_PATH: file });
  delete require.cache[require.resolve('../db')];
  const clean = () => ['', '.bak', '.tmp'].forEach((end) => fs.rmSync(file + end, { force: true }));
  clean();
  t.after(clean);

  const db = await require('../db').getDb();
  await db.exec('CREATE TABLE notes (text TEXT)');

  // A slow disk.
  const { writeFile } = fs.promises;
  let writing = 0;
  let most = 0;
  t.mock.method(fs.promises, 'writeFile', async (...args) => {
    most = Math.max(most, writing += 1);
    await writeFile(...args);
    await new Promise((ok) => setTimeout(ok, 400));
    writing -= 1;
  });
  const warned = t.mock.method(console, 'warn', () => {});

  await db.prepare('INSERT INTO notes (text) VALUES (?)').run('first');
  await new Promise((ok) => setTimeout(ok, 1100)); // its save is now under way
  assert.equal(writing, 1);
  await db.prepare('INSERT INTO notes (text) VALUES (?)').run('second');
  await db.close();

  assert.equal(most, 1, 'two saves at once would write the same temporary file');
  assert.equal(warned.mock.callCount(), 0, 'no save was skipped');
  const SQL = await require('sql.js')();
  const saved = new SQL.Database(fs.readFileSync(file)).exec('SELECT text FROM notes')[0].values.flat();
  assert.deepEqual(saved, ['first', 'second']);
});
