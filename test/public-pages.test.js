/** What the public pages say: one support address, no visitor tracking, no promises to get around spam filters. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = path.join(__dirname, '..', 'gfg-main');
const read = (file) => fs.readFileSync(path.join(app, file), 'utf8');
const files = fs.readdirSync(path.join(app, 'src'), { recursive: true }).map((f) => path.join('src', f)).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f));
const having = (words) => [...files, 'index.html', 'package.json'].filter((f) => words.test(read(f)));

test('the support address is written in one place, so every page shows where it goes', () => {
  assert.deepEqual(having(/peak(?:conix|xender)@gmail\.com/), [path.join('src', 'lib', 'support.ts')]);
});

test('no visitor tracking, as the Privacy page lists none', () => {
  assert.deepEqual(having(/clarity|google-analytics|googletagmanager/i), []);
});

test('no page promises a way around spam filters', () => {
  assert.deepEqual(having(/bypass\w* [^.\n]{0,20}spam|spam-bypass|99% [^.\n]{0,10}deliverab/i), []);
});

test('every public address in the sitemap is a page of the app', () => {
  const routes = [...read('src/App.tsx').matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]);
  const listed = [...read('public/sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
  assert.ok(listed.includes('/report-abuse'));
  for (const page of listed) assert.ok(routes.some((r) => new RegExp(`^${r.replace(/:\w+/g, '[^/]+')}$`).test(page)), page);
});

test('the Pricing page shows the limits accounts really have now', () => {
  const { DEFAULTS } = require('../lib/limits');
  const page = read('src/pages/Pricing.tsx');
  const now = (name) => Number(new RegExp(`name: '${name}', now: '([\\d,]+)'`).exec(page)[1].replace(/,/g, ''));
  assert.deepEqual({ mailboxes: now('Mailboxes'), dailySends: now('Emails a day'), contacts: now('Contacts') }, DEFAULTS);
});
