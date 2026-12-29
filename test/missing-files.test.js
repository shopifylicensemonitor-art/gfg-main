/** A file of an older version of the app: "not found", never the home page in its place. */
process.env.USE_SQLITE = 'true';
process.env.DATABASE_URL = '';
process.env.ENABLE_SCHEDULER = 'false';
process.env.JWT_SECRET = 'missing-files-test-secret';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('a missing app file is not found, and nobody keeps that answer', async (t) => {
  const server = require('../app').listen(0);
  t.after(() => server.close());
  const res = await fetch(`http://127.0.0.1:${server.address().port}/assets/Inbox-old.js`);
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-type'), /text\/plain/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('on Netlify the rule for missing app files comes before the one that answers with the app', () => {
  const pages = path.join(__dirname, '..', 'gfg-main', 'public');
  const rules = fs.readFileSync(path.join(pages, '_redirects'), 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('#')).map((l) => l.trim().split(/\s+/));
  const missing = rules.findIndex(([from]) => from === '/assets/*');
  assert.ok(missing >= 0 && missing < rules.findIndex(([from]) => from === '/*'));
  assert.equal(rules[missing][2], '404');
  assert.ok(fs.existsSync(path.join(pages, rules[missing][1])), 'the page it answers with exists');
});
