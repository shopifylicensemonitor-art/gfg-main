/**
 * The small parts a campaign is built on: sending hours in a time zone, filling
 * in placeholders, the plain-text version, and showing sent emails without
 * counting that as an open.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { isWithinSendingWindow, nextOpening, cleanSchedule } = require('../lib/sendingHours');
const { personalise, placeholdersIn, missingValues } = require('../lib/personalise');
const { htmlToText } = require('../lib/plainText');
const { injectTracking, withoutTracking } = require('../lib/tracking');

const OFFICE = { start_time: '08:00', end_time: '18:00', send_days: '1,2,3,4,5', time_zone: 'Africa/Lagos' }; // Lagos is an hour ahead of UTC
const openAt = (campaign, when) => isWithinSendingWindow(campaign, new Date(when));
const opensAt = (campaign, from) => nextOpening(campaign, new Date(from)).toISOString();

test('sending hours are in the campaign’s own time zone and days', () => {
  assert.equal(openAt(OFFICE, '2026-12-24T07:30:00Z'), true, 'Thursday 8:30 in Lagos');
  assert.equal(openAt(OFFICE, '2026-12-24T06:30:00Z'), false, 'Thursday 7:30');
  assert.equal(openAt(OFFICE, '2026-12-24T17:00:00Z'), true, 'the last minute counts');
  assert.equal(openAt(OFFICE, '2026-12-24T17:01:00Z'), false);
  assert.equal(openAt(OFFICE, '2026-12-26T10:00:00Z'), false, 'Saturday');
  assert.equal(openAt({ ...OFFICE, start_time: '00:00', end_time: '23:59' }, '2026-12-26T10:00:00Z'), false, 'all day, but not on Saturday');
  assert.equal(openAt({ ...OFFICE, time_zone: 'Asia/Tokyo' }, '2026-12-24T07:30:00Z'), true, '16:30 in Tokyo');
  assert.equal(openAt({ ...OFFICE, time_zone: 'Asia/Tokyo' }, '2026-12-24T10:00:00Z'), false, '19:00 in Tokyo');
});

test('hours over midnight belong to the day they started on', () => {
  const night = { ...OFFICE, start_time: '22:00', end_time: '06:00', send_days: '1' };
  assert.equal(openAt(night, '2026-12-21T22:00:00Z'), true, 'Monday 23:00');
  assert.equal(openAt(night, '2026-12-22T02:00:00Z'), true, 'Tuesday 3:00 is still Monday’s night');
  assert.equal(openAt(night, '2026-12-21T02:00:00Z'), false, 'Monday 3:00 is Sunday’s night');
});

test('campaigns from before go by the server’s clock, every day', () => {
  const old = { start_time: '09:00', end_time: '10:00' };
  const day = new Date(2026, 11, 26, 9, 30); // a Saturday, on this computer's clock
  assert.equal(isWithinSendingWindow(old, day), true);
  assert.equal(isWithinSendingWindow(old, new Date(2026, 11, 26, 11, 0)), false);
  assert.equal(isWithinSendingWindow({}, new Date(2026, 11, 26, 7, 0)), false, 'usual hours: 8 to 22');
});

test('the next opening skips closed days and follows clock changes', () => {
  assert.equal(opensAt(OFFICE, '2026-12-24T09:00:00Z'), '2026-12-24T09:00:00.000Z', 'open now');
  assert.equal(opensAt(OFFICE, '2026-12-25T19:20:30Z'), '2026-12-28T07:00:00.000Z', 'Friday evening to Monday 8:00');
  const newYork = { start_time: '08:00', end_time: '18:00', time_zone: 'America/New_York' };
  assert.equal(opensAt(newYork, '2027-03-14T01:00:00Z'), '2027-03-14T12:00:00.000Z', 'clocks go forward that night');
  assert.equal(opensAt(newYork, '2026-11-01T01:00:00Z'), '2026-11-01T13:00:00.000Z', 'clocks go back that night');
});

test('the next opening is always a moment the campaign may send, and never skips one', () => {
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const time = () => `${String(3 + Math.floor(Math.random() * 21)).padStart(2, '0')}:${pick(['00', '15', '59'])}`; // clocks change before 3:00
  for (let i = 0; i < 1500; i += 1) {
    const days = [1, 2, 3, 4, 5, 6, 7].filter(() => Math.random() < 0.4);
    const campaign = { start_time: time(), end_time: time(), send_days: days.join(','), time_zone: pick(['Africa/Lagos', 'America/New_York', 'Asia/Kolkata', 'Australia/Sydney', 'Europe/London']) };
    const from = new Date(Date.UTC(2026, 0, 1) + Math.floor(Math.random() * 365 * 1440) * 60000);
    const at = nextOpening(campaign, from);
    const about = JSON.stringify({ campaign, from, at });
    assert.ok(at >= from && isWithinSendingWindow(campaign, at), about);
    if (at > from) assert.ok(!isWithinSendingWindow(campaign, new Date(at.getTime() - 60000)), `open a minute earlier: ${about}`);
  }
});

test('a schedule that makes no sense is refused with a reason', () => {
  for (const [body, reason] of [[{ start_time: '8am' }, /08:00/], [{ end_time: '25:00' }, /08:00/], [{ time_zone: 'Mars/Base' }, /time zone/], [{ send_days: [] }, /at least one day/]]) {
    assert.match(cleanSchedule(body).error, reason);
  }
  assert.deepEqual(cleanSchedule({ send_days: [5, 1, 1, 9], time_zone: '' }).values, { time_zone: null, send_days: '1,5' });
  assert.deepEqual(cleanSchedule({ send_days: [1, 2, 3, 4, 5, 6, 7] }).values, { send_days: null }, 'every day');
  assert.deepEqual(cleanSchedule({ name: 'x' }).values, {}, 'only what was given');
});

test('placeholders and choices are filled in for one person', () => {
  for (const c of require('./fixtures/personalise.json')) {
    const seen = new Set();
    for (let i = 0; i < 60; i += 1) seen.add(personalise(c.text, c.to, c.fields, c.sender || ''));
    assert.deepEqual([...seen].sort(), [...c.out].sort(), c.about);
    assert.deepEqual([...new Set([personalise(c.text, c.to, JSON.stringify(c.fields), c.sender || '')])].every((out) => c.out.includes(out)), true, `${c.about}, stored as text`);
  }
});

test('it says which placeholders some people have nothing for', () => {
  const people = [
    { recipient_email: 'ada@shop.example', fields: '{"first_name":"Ada","city":"Lagos"}' },
    { recipient_email: 'bob@shop.example', fields: null },
    { recipient_email: 'cy@shop.example', fields: '{"first_name":""}' },
  ];
  assert.deepEqual(placeholdersIn('{{first_name}} {city} {Hi|Hello} {{city|your city}} {{email}} {{unsubscribe_link}}'), ['first_name', 'city']);
  assert.deepEqual(missingValues(people, 'Hi {{first_name}} from {{city}}, {{email}}'), [
    { field: 'first_name', people: 2, shows: 'bob' },
    { field: 'city', people: 2, shows: '' },
  ]);
  assert.deepEqual(missingValues(people.slice(0, 1), 'Hi {{first_name}} from {{city}}'), []);
});

test('the plain-text version reads like the email', () => {
  for (const [html, text] of [
    ['<p>Hi <b>Ada</b>,</p><p>See <a href="https://x.example/a?b=1&amp;c=2">our site</a>.</p>', 'Hi Ada,\n\nSee our site (https://x.example/a?b=1&c=2).'],
    ['<a href="https://x.example">https://x.example</a> <a href="mailto:me@x.example">me@x.example</a> <a href="#top">Top</a>', 'https://x.example me@x.example Top'],
    ['<style>p{color:red}</style><h1>Title</h1>\n<ul>\n<li>One</li>\n<li>Two</li>\n</ul><p>Tom &amp; Jo&nbsp;&#8211; &euro;5<br>Bye</p>', 'Title\n\n- One\n- Two\n\nTom & Jo – €5\nBye'],
    ['', ''],
  ]) assert.equal(htmlToText(html), text);
});

test('a sent email is shown without the parts that count opens and clicks', () => {
  process.env.TRACKING_BASE_URL = 'https://app.example';
  const written = '<p>Hi, <a href="https://shop.example/a?b=1&amp;c=50%">see this</a>, <a href=\'mailto:me@x.example\'>write</a> <img src="https://shop.example/logo.png"></p>';
  const sent = injectTracking(written, 7);
  assert.match(sent, /api\/track\/click\/7.*api\/track\/open\/7/s);
  assert.ok(sent.includes(encodeURIComponent('https://shop.example/a?b=1&c=50%')), 'the reader ends up at the real address');
  assert.equal(withoutTracking(sent), written);
  assert.equal(withoutTracking(null), '');
});
