const test = require('node:test');
const assert = require('node:assert/strict');
const { pacingFor, nextSendAt, isWaiting, validatePacing, parseTime } = require('../lib/sendPacing');

const DAY = 86400000;
const start = Date.parse('2026-12-01T09:00:00Z');

test('a new mailbox ramps from its start limit to the full limit', () => {
  const acct = { daily_limit: 440, ramp_start: 20, ramp_days: 21, ramp_started_at: new Date(start).toISOString() };
  assert.equal(pacingFor(acct, start).todayLimit, 20);
  assert.equal(pacingFor(acct, start).rampDay, 1);
  assert.equal(pacingFor(acct, start + 7 * DAY).todayLimit, 20 + Math.round((420 * 7) / 21));
  assert.equal(pacingFor(acct, start + 21 * DAY).todayLimit, 440);
  assert.equal(pacingFor(acct, start + 21 * DAY).ramping, false);
});

test('ramp off, missing values and odd settings fall back safely', () => {
  assert.equal(pacingFor({ daily_limit: 300, ramp_enabled: 0, created_at: '2026-12-21 10:00:00' }, start).todayLimit, 300);
  assert.equal(pacingFor({ daily_limit: 10, ramp_start: 50, ramp_started_at: new Date(start).toISOString() }, start).todayLimit, 10);
  assert.equal(pacingFor({}, start).todayLimit, 20); // defaults: 450 ramping from 20, day 1
  assert.equal(parseTime('2026-12-21 10:00:00'), Date.parse('2026-12-21T10:00:00Z'));
});

test('gaps: next send time stays within the mailbox bounds', () => {
  const acct = { min_gap_seconds: 60, max_gap_seconds: 180 };
  assert.equal(nextSendAt(acct, start, () => 0), new Date(start + 60000).toISOString());
  assert.equal(nextSendAt(acct, start, () => 0.9999), new Date(start + 180000).toISOString());
  assert.equal(nextSendAt({ min_gap_seconds: 200, max_gap_seconds: 100 }, start, () => 0), new Date(start + 100000).toISOString());
  assert.equal(isWaiting({ next_send_at: new Date(start + 1000).toISOString() }, start), true);
  assert.equal(isWaiting({ next_send_at: new Date(start - 1000).toISOString() }, start), false);
  assert.equal(isWaiting({ next_send_at: null }, start), false);
});

test('settings changes are validated', () => {
  assert.deepEqual(validatePacing({ daily_limit: 100, ramp_enabled: false }).values, { daily_limit: 100, ramp_enabled: 0 });
  assert.match(validatePacing({ daily_limit: 0 }).error, /daily_limit/);
  assert.match(validatePacing({ min_gap_seconds: 300, max_gap_seconds: 60 }).error, /shortest gap/);
  assert.match(validatePacing({ ramp_days: 2.5 }).error, /ramp_days/);
  assert.ok(validatePacing({ restart_ramp: true }).values.ramp_started_at);
});
