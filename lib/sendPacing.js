/**
 * lib/sendPacing.js — how fast each sender mailbox may send.
 *
 * Ramp-up: a newly connected mailbox starts at a small daily limit and grows
 * in a straight line to its full daily limit over a number of days, so a new
 * Gmail account is not flagged for sudden volume.
 *
 * Gaps: after every send a mailbox waits a random number of seconds before
 * it may send again, wherever the next email comes from.
 */

const DAY_MS = 86400000;

const PACING_DEFAULTS = Object.freeze({
  daily_limit: 450,
  ramp_enabled: 1,
  ramp_start: 20,
  ramp_days: 21,
  min_gap_seconds: 60,
  max_gap_seconds: 180,
});

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** SQLite gives 'YYYY-MM-DD HH:MM:SS' (UTC), Postgres a Date or ISO string. */
function parseTime(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  let s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(s)) s = `${s.replace(' ', 'T')}Z`;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}

/** Today's limit for a mailbox, with where it is in its ramp. */
function pacingFor(account, now = Date.now()) {
  const fullLimit = Math.max(0, Math.round(num(account.daily_limit, PACING_DEFAULTS.daily_limit)));
  const rampEnabled = num(account.ramp_enabled, PACING_DEFAULTS.ramp_enabled) !== 0;
  const rampDays = Math.max(1, Math.round(num(account.ramp_days, PACING_DEFAULTS.ramp_days)));
  const rampStart = Math.min(fullLimit, Math.max(1, Math.round(num(account.ramp_start, PACING_DEFAULTS.ramp_start))));
  const startedAt = parseTime(account.ramp_started_at) ?? parseTime(account.created_at) ?? now;
  const day = Math.max(0, Math.floor((now - startedAt) / DAY_MS));

  if (!rampEnabled || day >= rampDays) {
    return { todayLimit: fullLimit, fullLimit, rampDay: null, rampDays, ramping: false };
  }
  const todayLimit = rampStart + Math.round(((fullLimit - rampStart) * day) / rampDays);
  return { todayLimit, fullLimit, rampDay: day + 1, rampDays, ramping: true };
}

/** Gap bounds in seconds, always sane (min <= max, at least 0). */
function gapBounds(account) {
  const a = Math.max(0, Math.round(num(account.min_gap_seconds, PACING_DEFAULTS.min_gap_seconds)));
  const b = Math.max(0, Math.round(num(account.max_gap_seconds, PACING_DEFAULTS.max_gap_seconds)));
  return { min: Math.min(a, b), max: Math.max(a, b) };
}

/** When this mailbox may send next, as an ISO string. */
function nextSendAt(account, now = Date.now(), random = Math.random) {
  const { min, max } = gapBounds(account);
  const seconds = min + Math.floor(random() * (max - min + 1));
  return new Date(now + seconds * 1000).toISOString();
}

/** True while the mailbox is still waiting out its gap. */
function isWaiting(account, now = Date.now()) {
  const t = parseTime(account.next_send_at);
  return t !== null && t > now;
}

/** Validate a settings change from the API; returns { values } or { error }. */
function validatePacing(body = {}) {
  const out = {};
  const ints = {
    daily_limit: [1, 2000],
    ramp_start: [1, 2000],
    ramp_days: [1, 90],
    min_gap_seconds: [0, 3600],
    max_gap_seconds: [0, 3600],
  };
  for (const [key, [lo, hi]] of Object.entries(ints)) {
    if (body[key] === undefined || body[key] === null || body[key] === '') continue;
    const n = Number(body[key]);
    if (!Number.isInteger(n) || n < lo || n > hi) return { error: `${key} must be a whole number from ${lo} to ${hi}.` };
    out[key] = n;
  }
  if (body.ramp_enabled !== undefined) out.ramp_enabled = body.ramp_enabled ? 1 : 0;
  if (out.min_gap_seconds !== undefined && out.max_gap_seconds !== undefined && out.min_gap_seconds > out.max_gap_seconds) {
    return { error: 'The shortest gap cannot be longer than the longest gap.' };
  }
  if (body.restart_ramp) out.ramp_started_at = new Date().toISOString();
  return { values: out };
}

module.exports = { PACING_DEFAULTS, pacingFor, nextSendAt, isWaiting, gapBounds, validatePacing, parseTime };
