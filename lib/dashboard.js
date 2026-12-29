/**
 * lib/dashboard.js — what the Home screen shows for one account: sends per
 * day, each mailbox's health, campaigns that should be sending but aren't, the
 * latest emails, and the first-run checklist.
 *
 * Every query is limited to one user_id.
 */
const { pacingFor, parseTime } = require('./sendPacing');
const { validZone, isWithinSendingWindow } = require('./sendingHours');
const { loadLimits } = require('./limits');
const { explainSmtpError } = require('./smtpConfig');

const DAY_MS = 24 * 60 * 60 * 1000;
/** A free mailbox with an email due sends within a minute or two; half an hour of silence is a problem. */
const QUIET_MS = 30 * 60 * 1000;

const num = (v) => Number(v) || 0;

/** How far a zone is ahead of UTC at a moment, in milliseconds. */
function zoneOffset(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(ms).map((part) => [part.type, part.value]));
  return Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}

/** The last `count` calendar days in a zone, oldest first: { date, start } (start is a UTC moment). */
function recentDays(now, tz, count = 7) {
  const local = new Date(now + zoneOffset(now, tz));
  const days = [];
  for (let back = count - 1; back >= 0; back -= 1) {
    const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - back);
    // Worked out twice: around a clock change the first guess can use the wrong offset.
    const guess = midnight - zoneOffset(midnight, tz);
    days.push({ date: new Date(midnight).toISOString().slice(0, 10), start: midnight - zoneOffset(guess, tz) });
  }
  return days;
}

/** A moment in the form this database stores in created_at. */
function stamp(db, ms) {
  const iso = new Date(ms).toISOString();
  return db._isPg ? iso : iso.replace('T', ' ').slice(0, 19);
}

function isoOrNull(value) {
  const t = parseTime(value);
  return t === null ? null : new Date(t).toISOString();
}

/** Emails sent and failed on each of the last 7 days (oldest first), from the send log. */
async function sendsPerDay(db, userId, { tz = 'UTC', now = Date.now(), count = 7 } = {}) {
  const days = recentDays(now, tz, count);
  const newestFirst = days.map((_, i) => i).reverse();
  const rows = await db.prepare(`
    SELECT status, CASE ${newestFirst.map((i) => `WHEN created_at >= ? THEN ${i}`).join(' ')} END AS day_index, COUNT(*) AS n
    FROM logs
    WHERE user_id = ? AND created_at >= ? AND status IN ('sent', 'failed')
    GROUP BY status, day_index
  `).all(...newestFirst.map((i) => stamp(db, days[i].start)), userId, stamp(db, days[0].start));

  const out = days.map((d) => ({ date: d.date, sent: 0, failed: 0 }));
  for (const r of rows) {
    const day = out[Number(r.day_index)];
    if (day) day[r.status] += num(r.n);
  }
  return out;
}

/**
 * What a send error says about the mailbox itself: 'signin', 'limit',
 * 'connection', or null when it's about the recipient or something else.
 */
function mailboxProblem(message) {
  const m = String(message || '');
  if (/invalid_grant|invalid_client|unauthorized_client|invalid credentials|invalid authentication|insufficient (authentication scopes|permission)|no refresh token|username and password not accepted|saved sign-in|application-specific password|invalid login|authentication failed|\bEAUTH\b/i.test(m)) return 'signin';
  if (/daily user sending|user-rate limit|quota exceeded|sending limit|too many (login|messages|emails)/i.test(m)) return 'limit';
  if (/ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ECONNRESET|connection timeout|greeting never received/i.test(m)) return 'connection';
  return null;
}

/** Each mailbox with today's use, its ramp, and anything stopping it from sending. */
async function mailboxes(db, userId, now = Date.now()) {
  const rows = await db.prepare(`
    SELECT id, email, display_name, type, status, daily_sent, daily_limit, next_send_at, created_at,
           ramp_enabled, ramp_start, ramp_days, ramp_started_at,
           send_as, checked_at, check_problem,
           CASE WHEN type = 'oauth' AND COALESCE(refresh_token, '') = '' THEN 1 ELSE 0 END AS no_token
    FROM accounts WHERE user_id = ? ORDER BY id
  `).all(userId);
  if (rows.length === 0) return [];

  // The newest attempt from each mailbox in the past day: a later success clears an old error.
  const attempts = await db.prepare(`
    SELECT account_id, status, message, created_at FROM logs WHERE id IN (
      SELECT MAX(id) FROM logs WHERE user_id = ? AND account_id IS NOT NULL AND created_at >= ? GROUP BY account_id
    )
  `).all(userId, stamp(db, now - DAY_MS));
  const problems = new Map(attempts
    .filter((a) => a.status === 'failed' || a.status === 'retry')
    .map((a) => [Number(a.account_id), { what: mailboxProblem(a.message), at: Date.parse(isoOrNull(a.created_at)) || 0 }]));
  /** The regular check knows best; an error from before it no longer counts, except a limit, which it can't see. */
  const problemOf = (a) => {
    if (num(a.no_token)) return 'signin';
    if (a.check_problem) return a.check_problem;
    const { what = null, at = 0 } = problems.get(Number(a.id)) || {};
    return what && what !== 'limit' && a.checked_at && Date.parse(a.checked_at) > at + 1000 ? null : what;
  };

  const waiting = await db.prepare(`
    SELECT q.account_id, COUNT(*) AS n FROM queue q JOIN campaigns c ON c.id = q.campaign_id
    WHERE c.user_id = ? AND c.status = 'sending' AND q.status = 'pending' AND q.account_id IS NOT NULL
    GROUP BY q.account_id
  `).all(userId);
  const waitingFor = new Map(waiting.map((w) => [Number(w.account_id), num(w.n)]));

  return rows.map((a) => {
    const pace = pacingFor(a, now);
    return {
      id: a.id,
      email: a.email,
      display_name: a.display_name || '',
      type: a.type,
      status: a.status,
      daily_sent: num(a.daily_sent),
      daily_limit: num(a.daily_limit),
      today_limit: pace.todayLimit,
      ramp_day: pace.rampDay,
      ramp_days: pace.rampDays,
      next_send_at: isoOrNull(a.next_send_at),
      waiting: waitingFor.get(Number(a.id)) || 0,
      send_as: a.check_problem === 'alias' ? a.send_as : null,
      checked_at: a.checked_at || null,
      problem: problemOf(a),
    };
  });
}

/** Sending and paused campaigns with how far they've got. `stuck` ones should be sending but aren't. */
async function campaignProgress(db, userId, senders, { now = Date.now(), room = Infinity } = {}) {
  const rows = await db.prepare(`
    SELECT c.id, c.name, c.status, c.total_contacts,
           SUM(CASE WHEN q.status = 'sent' THEN 1 ELSE 0 END) AS sent,
           SUM(CASE WHEN q.status IN ('pending', 'sending') THEN 1 ELSE 0 END) AS waiting,
           SUM(CASE WHEN q.status = 'failed' THEN 1 ELSE 0 END) AS failed,
           SUM(CASE WHEN q.status = 'sent' AND COALESCE(q.step_number, 1) = 1 THEN 1 ELSE 0 END) AS reached,
           SUM(CASE WHEN q.status IN ('pending', 'sending') AND q.step_number > 1 THEN 1 ELSE 0 END) AS followups_waiting,
           (SELECT COUNT(*) FROM campaign_recipients r WHERE r.campaign_id = c.id AND r.status = 'replied') AS replied
    FROM campaigns c
    LEFT JOIN queue q ON q.campaign_id = c.id
    WHERE c.user_id = ? AND c.status IN ('sending', 'paused')
    GROUP BY c.id, c.name, c.status, c.total_contacts
    ORDER BY c.id DESC
    LIMIT 10
  `).all(userId);
  const stuck = await stuckCampaigns(db, userId, senders, { now, room });
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    status: c.status,
    total_contacts: num(c.total_contacts),
    sent: num(c.sent),
    waiting: num(c.waiting),
    failed: num(c.failed),
    replied: num(c.replied),
    reached: num(c.reached),
    followups_waiting: num(c.followups_waiting),
    stuck: stuck.has(Number(c.id)),
  }));
}

/**
 * Campaigns with an email that has been due for half an hour, inside their
 * sending hours, from a mailbox that was free and under its limit all that
 * time. Waiting for the morning, the gap between sends or tomorrow's limit is
 * normal and doesn't count.
 */
async function stuckCampaigns(db, userId, senders, { now = Date.now(), room = Infinity } = {}) {
  const since = now - QUIET_MS;
  const free = new Set(senders.filter((s) => {
    const nextAt = parseTime(s.next_send_at);
    return s.status === 'active' && !s.problem && s.daily_sent < s.today_limit && (nextAt === null || nextAt <= since);
  }).map((s) => Number(s.id)));
  if (free.size === 0 || room <= 0) return new Set();

  const due = await db.prepare(`
    SELECT DISTINCT c.id, c.start_time, c.end_time, c.send_days, c.time_zone, q.account_id
    FROM queue q JOIN campaigns c ON c.id = q.campaign_id
    WHERE c.user_id = ? AND c.status = 'sending' AND q.status = 'pending' AND q.scheduled_at <= ?
  `).all(userId, new Date(since).toISOString());
  return new Set(due
    .filter((d) => free.has(Number(d.account_id)))
    .filter((d) => isWithinSendingWindow(d, new Date(now)) && isWithinSendingWindow(d, new Date(since)))
    .map((d) => Number(d.id)));
}

/** The last few emails that went out or failed, newest first. */
async function latestSends(db, userId, limit = 5) {
  const rows = await db.prepare(`
    SELECT l.id, l.recipient_email, l.status, l.message, l.created_at, c.name AS campaign_name, a.email AS account_email
    FROM logs l
    LEFT JOIN campaigns c ON c.id = l.campaign_id
    LEFT JOIN accounts a ON a.id = l.account_id
    WHERE l.user_id = ? AND l.status IN ('sent', 'failed', 'replied')
    ORDER BY l.id DESC LIMIT ?
  `).all(userId, limit);
  return rows.map((r) => ({
    id: r.id,
    recipient_email: r.recipient_email,
    status: r.status,
    error: r.status === 'failed' ? explainSmtpError(r.message).slice(0, 200) : null,
    campaign_name: r.campaign_name || null,
    account_email: r.account_email || null,
    at: isoOrNull(r.created_at),
  }));
}

/** Everything Home adds on top of the basic counts. */
async function homeData(db, userId, { browserZone = null, now = Date.now() } = {}) {
  const has = async (table) => Boolean(await db.prepare(`SELECT 1 AS yes FROM ${table} WHERE user_id = ? LIMIT 1`).get(userId));
  const saved = await db.prepare("SELECT value FROM user_settings WHERE user_id = ? AND key = 'TIME_ZONE'").get(userId);
  const tz = validZone(saved && saved.value) || validZone(browserZone) || 'UTC';

  const senders = await mailboxes(db, userId, now);
  const usedToday = senders.reduce((n, s) => n + s.daily_sent, 0);
  const planRoom = Math.max(0, (await loadLimits(db, userId)).dailySends - usedToday);
  const mailboxRoom = senders
    .filter((s) => s.status === 'active' && s.problem !== 'signin')
    .reduce((n, s) => n + Math.max(0, s.today_limit - s.daily_sent), 0);

  // Set when many failures in an hour made the scheduler pause this account's campaigns.
  const autoPaused = await db.prepare(`
    SELECT detail, created_at FROM account_events
    WHERE user_id = ? AND type = 'sending.auto_paused' AND created_at >= ? ORDER BY id DESC LIMIT 1
  `).get(userId, stamp(db, now - 2 * DAY_MS));

  // Why the newest failure today happened.
  const lastFailure = await db.prepare("SELECT message FROM logs WHERE user_id = ? AND status = 'failed' AND created_at >= ? ORDER BY id DESC LIMIT 1")
    .get(userId, stamp(db, recentDays(now, tz, 1)[0].start));

  return {
    time_zone: tz,
    daily: await sendsPerDay(db, userId, { tz, now }),
    last_failure: lastFailure ? explainSmtpError(lastFailure.message).slice(0, 200) : null,
    senders,
    room_today: Math.min(planRoom, mailboxRoom),
    progress: await campaignProgress(db, userId, senders, { now, room: planRoom }),
    latest: await latestSends(db, userId),
    auto_paused: autoPaused ? { detail: autoPaused.detail, at: isoOrNull(autoPaused.created_at) } : null,
    setup: {
      mailbox: senders.length > 0,
      contacts: await has('contacts'),
      campaign: await has('campaigns'),
    },
  };
}

module.exports = { homeData, recentDays, validZone, sendsPerDay, mailboxProblem, mailboxes, stuckCampaigns, latestSends, isoOrNull };
