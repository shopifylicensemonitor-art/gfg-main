/**
 * lib/campaignProgress.js — how campaigns are doing: the list, one campaign's
 * numbers, its people, what happened, and how its emails look.
 *
 * The list is limited to one user_id; the rest works on a campaign the route
 * has already checked is theirs.
 */
const { mailboxes, stuckCampaigns, isoOrNull } = require('./dashboard');
const { senderIds, versionsOf } = require('./campaignForm');
const { personalise, parseFields } = require('./personalise');
const { followUpSubject } = require('./followUps');
const { nextOpening, parseDays } = require('./sendingHours');
const { explainSmtpError } = require('./smtpConfig');
const { unsubscribeLink } = require('./unsubscribe');
const { withoutTracking } = require('./tracking');
const { parseTime } = require('./sendPacing');
const { loadLimits } = require('./limits');

const DAY_MS = 24 * 60 * 60 * 1000;
const num = (v) => Number(v) || 0;

const COUNTS = `
  SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent,
  SUM(CASE WHEN status IN ('pending', 'sending') THEN 1 ELSE 0 END) AS waiting,
  SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
  SUM(CASE WHEN COALESCE(opens_count, 0) > 0 THEN 1 ELSE 0 END) AS opened,
  SUM(CASE WHEN COALESCE(clicks_count, 0) > 0 THEN 1 ELSE 0 END) AS clicked`;

/**
 * When each running campaign sends next: once an email is due, its mailbox is
 * free and the sending hours are open. `blocked` says why none of its
 * mailboxes can send: 'paused', 'signin' or 'removed'. `stuck` ones should be
 * sending but aren't.
 */
async function nextSends(db, userId, senders, now) {
  const { dailySends } = await loadLimits(db, userId);
  const room = dailySends - senders.reduce((n, s) => n + s.daily_sent, 0);
  const stuck = await stuckCampaigns(db, userId, senders, { now, room });
  const byId = new Map(senders.map((s) => [Number(s.id), s]));
  const tomorrow = (Math.floor(now / DAY_MS) + 1) * DAY_MS; // when the daily counters start again

  const lines = await db.prepare(`
    SELECT c.id, c.start_time, c.end_time, c.send_days, c.time_zone, q.account_id, MIN(q.scheduled_at) AS due
    FROM queue q JOIN campaigns c ON c.id = q.campaign_id
    WHERE c.user_id = ? AND c.status = 'sending' AND q.status = 'pending'
    GROUP BY c.id, c.start_time, c.end_time, c.send_days, c.time_zone, q.account_id
  `).all(userId);

  const found = new Map();
  for (const line of lines) {
    const id = Number(line.id);
    if (!found.has(id)) found.set(id, { at: Infinity, blocked: null });
    const next = found.get(id);
    const sender = byId.get(Number(line.account_id));
    if (!sender) next.blocked = 'removed';
    else if (sender.status !== 'active') next.blocked = 'paused';
    else if (sender.problem === 'signin') next.blocked = 'signin';
    else {
      const full = room <= 0 || sender.daily_sent >= sender.today_limit;
      const free = Math.max(now, parseTime(line.due) || 0, parseTime(sender.next_send_at) || 0, full ? tomorrow : 0);
      next.at = Math.min(next.at, nextOpening(line, new Date(free)).getTime());
    }
  }
  return (campaignId) => {
    const { at, blocked } = found.get(Number(campaignId)) || { at: Infinity, blocked: null };
    const known = at !== Infinity;
    return { next_send_at: known ? new Date(at).toISOString() : null, blocked: known ? null : blocked, stuck: stuck.has(Number(campaignId)) };
  };
}

/** Every campaign of one customer, newest first, with its numbers. */
async function listCampaigns(db, userId, now = Date.now()) {
  const own = 'SELECT id FROM campaigns WHERE user_id = ?';
  const rows = await db.prepare(`
    SELECT c.id, c.name, c.status, c.contact_list, c.total_contacts, c.created_at, c.content_mode, c.content_variations,
           q.sent, q.waiting, q.failed, q.opened, q.clicked, q.reached, r.replied, l.people AS list_size, s.follow_ups
    FROM campaigns c
    LEFT JOIN (SELECT campaign_id, ${COUNTS}, SUM(CASE WHEN status = 'sent' AND COALESCE(step_number, 1) = 1 THEN 1 ELSE 0 END) AS reached
      FROM queue WHERE campaign_id IN (${own}) GROUP BY campaign_id) q ON q.campaign_id = c.id
    LEFT JOIN (SELECT campaign_id, COUNT(*) AS replied
      FROM campaign_recipients WHERE status = 'replied' AND campaign_id IN (${own}) GROUP BY campaign_id) r ON r.campaign_id = c.id
    LEFT JOIN (SELECT campaign_id, COUNT(*) AS follow_ups
      FROM campaign_steps WHERE step_number > 1 AND campaign_id IN (${own}) GROUP BY campaign_id) s ON s.campaign_id = c.id
    LEFT JOIN (SELECT list_name, COUNT(*) AS people FROM contacts WHERE user_id = ? GROUP BY list_name) l ON l.list_name = c.contact_list
    WHERE c.user_id = ?
    ORDER BY c.id DESC
  `).all(userId, userId, userId, userId, userId);

  const next = rows.some((c) => c.status === 'sending')
    ? await nextSends(db, userId, await mailboxes(db, userId, now), now)
    : () => ({ next_send_at: null, blocked: null, stuck: false });
  return rows.map((c) => {
    const draft = c.status === 'draft';
    return {
      id: c.id,
      name: c.name,
      status: c.status,
      contact_list: c.contact_list || '',
      created_at: isoOrNull(c.created_at),
      // A draft from an import already has its people waiting; other drafts go by their list as it is now.
      people: draft ? num(c.waiting) || num(c.list_size) : num(c.total_contacts),
      reached: num(c.reached),
      sent: num(c.sent),
      waiting: draft ? 0 : num(c.waiting),
      failed: num(c.failed),
      replied: num(c.replied),
      opened: num(c.opened),
      clicked: num(c.clicked),
      follow_ups: num(c.follow_ups),
      versions: (versionsOf(c) || [c]).length,
      ...next(c.id),
    };
  });
}

/** One campaign: its settings in short, the numbers per email and in total, and what stands in its way. */
async function campaignSummary(db, c, now = Date.now()) {
  const steps = await db.prepare('SELECT step_number, subject, delay_seconds FROM campaign_steps WHERE campaign_id = ? ORDER BY step_number').all(c.id);
  const counts = await db.prepare(`SELECT COALESCE(step_number, 1) AS step_number, ${COUNTS} FROM queue WHERE campaign_id = ? GROUP BY COALESCE(step_number, 1)`).all(c.id);
  const people = await db.prepare('SELECT status, COALESCE(current_step, 1) AS step_number, COUNT(*) AS n FROM campaign_recipients WHERE campaign_id = ? GROUP BY status, COALESCE(current_step, 1)').all(c.id);
  const errors = await db.prepare("SELECT error, COUNT(*) AS n FROM queue WHERE campaign_id = ? AND status = 'failed' GROUP BY error").all(c.id);

  const draft = c.status === 'draft';
  const numbers = [...new Set([1, ...steps.map((s) => Number(s.step_number)), ...counts.map((s) => Number(s.step_number))])].sort((a, b) => a - b);
  const stepRows = numbers.map((n) => {
    const written = steps.find((s) => Number(s.step_number) === n) || {};
    const row = counts.find((s) => Number(s.step_number) === n) || {};
    return {
      step_number: n,
      subject: written.subject || (n === 1 ? c.subject : '') || '',
      delay_seconds: written.delay_seconds ?? null,
      sent: num(row.sent),
      waiting: draft ? 0 : num(row.waiting),
      failed: num(row.failed),
      opened: num(row.opened),
      clicked: num(row.clicked),
      replied: people.filter((p) => p.status === 'replied' && Number(p.step_number) === n).reduce((t, p) => t + num(p.n), 0),
    };
  });

  const recipients = {};
  for (const p of people) recipients[p.status] = (recipients[p.status] || 0) + num(p.n);
  const reasons = new Map();
  for (const e of errors) {
    const reason = explainSmtpError(e.error) || 'No reason given';
    reasons.set(reason, (reasons.get(reason) || 0) + num(e.n));
  }

  const senders = await mailboxes(db, c.user_id, now);
  const chosen = senderIds(c);
  const sum = (key) => stepRows.reduce((t, s) => t + s[key], 0);
  return {
    campaign: {
      id: c.id, name: c.name, status: c.status, contact_list: c.contact_list || '', total_contacts: num(c.total_contacts), created_at: isoOrNull(c.created_at),
      start_time: c.start_time || '08:00', end_time: c.end_time || '22:00', time_zone: c.time_zone || null, send_days: parseDays(c.send_days),
      send_order: c.send_order || 'series', versions: (versionsOf(c) || [c]).length,
    },
    senders: (chosen ? senders.filter((s) => chosen.includes(Number(s.id))) : senders)
      .map((s) => ({ id: s.id, email: s.email, type: s.type, status: s.status, problem: s.problem, daily_sent: s.daily_sent, today_limit: s.today_limit })),
    steps: stepRows,
    recipients,
    totals: {
      people: Object.values(recipients).reduce((a, b) => a + b, 0),
      sent: sum('sent'), waiting: sum('waiting'), failed: sum('failed'), opened: sum('opened'), clicked: sum('clicked'),
      replied: recipients.replied || 0,
      unsubscribed: recipients.unsubscribed || 0,
    },
    failures: [...reasons].map(([reason, n]) => ({ reason, people: n })).sort((a, b) => b.people - a.people),
    ...(await nextSends(db, c.user_id, senders, now))(c.id),
  };
}

/** Each person of a campaign with where they are: replied, unsubscribed, failed, waiting for an email, or sent everything so far. */
const PEOPLE = `
  SELECT r.recipient_email, r.current_step, r.last_sent_at, q.step_number, q.scheduled_at, q.error, q.fields,
         CASE WHEN r.status IN ('replied', 'unsubscribed') THEN r.status
              WHEN r.status = 'bounced' THEN 'failed'
              WHEN q.status = 'failed' THEN 'failed'
              WHEN q.status IN ('pending', 'sending') THEN 'waiting'
              ELSE 'sent' END AS state
  FROM campaign_recipients r
  LEFT JOIN (SELECT recipient_email, MAX(id) AS id FROM queue WHERE campaign_id = ? GROUP BY recipient_email) newest
    ON newest.recipient_email = r.recipient_email
  LEFT JOIN queue q ON q.id = newest.id
  WHERE r.campaign_id = ?`;

function nameIn(fields) {
  const f = parseFields(fields);
  return [f.first_name || f.firstName || f.name, f.last_name || f.lastName].filter(Boolean).join(' ');
}

/** step and at belong to the state: the email they wait for, the one that failed, or the last one they got. */
function personRow(p) {
  const ahead = p.state === 'waiting' || p.state === 'failed';
  return {
    email: p.recipient_email,
    name: nameIn(p.fields),
    state: p.state,
    step: Number(ahead ? p.step_number : p.current_step) || 1,
    at: isoOrNull(p.state === 'waiting' ? p.scheduled_at : p.last_sent_at),
    error: p.state === 'failed' ? explainSmtpError(p.error) : null,
  };
}

/** The people in a campaign, a page at a time: { counts, total, rows }. */
async function campaignPeople(db, campaignId, { search = '', state = '', limit = 50, offset = 0 } = {}) {
  const counts = { all: 0, waiting: 0, sent: 0, replied: 0, failed: 0, unsubscribed: 0 };
  for (const r of await db.prepare(`SELECT state, COUNT(*) AS n FROM (${PEOPLE}) p GROUP BY state`).all(campaignId, campaignId)) {
    counts[r.state] = num(r.n);
    counts.all += num(r.n);
  }

  const where = [];
  const args = [campaignId, campaignId];
  if (state) {
    where.push('state = ?');
    args.push(state);
  }
  if (search.trim()) {
    const like = `%${search.trim().toLowerCase().replace(/[\\%_]/g, '\\$&')}%`;
    where.push("(LOWER(recipient_email) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(fields, '')) LIKE ? ESCAPE '\\')");
    args.push(like, like);
  }
  const from = `FROM (${PEOPLE}) p ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}`;
  const total = await db.prepare(`SELECT COUNT(*) AS n ${from}`).get(...args);
  const order = state === 'waiting' ? 'scheduled_at, recipient_email' : 'CASE WHEN last_sent_at IS NULL THEN 1 ELSE 0 END, last_sent_at DESC, recipient_email';
  const rows = await db.prepare(`SELECT * ${from} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...args, limit, offset);
  return { counts, total: num(total.n), rows: rows.map(personRow) };
}

/** One person: where they are, and each email they got or are waiting for. Null if they aren't in the campaign. */
async function campaignPerson(db, campaignId, email) {
  const address = String(email).toLowerCase();
  const person = await db.prepare(`SELECT * FROM (${PEOPLE}) p WHERE LOWER(recipient_email) = ?`).get(campaignId, campaignId, address);
  if (!person) return null;
  const emails = await db.prepare(`
    SELECT q.id, q.step_number, q.status, q.scheduled_at, q.sent_at, q.error, q.final_subject, q.final_body, q.opens_count, q.clicks_count, a.email AS sender
    FROM queue q LEFT JOIN accounts a ON a.id = q.account_id
    WHERE q.campaign_id = ? AND LOWER(q.recipient_email) = ? ORDER BY q.id
  `).all(campaignId, address);
  return {
    ...personRow(person),
    emails: emails.map((e) => ({
      id: e.id,
      step: Number(e.step_number) || 1,
      status: e.status === 'sending' ? 'pending' : e.status,
      at: isoOrNull(e.status === 'sent' ? e.sent_at : e.scheduled_at),
      sender: e.sender || null,
      subject: e.final_subject || '',
      body_html: withoutTracking(e.final_body),
      error: e.status === 'sent' ? null : explainSmtpError(e.error) || null,
      opened: num(e.opens_count) > 0,
      clicked: num(e.clicks_count) > 0,
    })),
  };
}

/** What happened in a campaign, newest first: emails that went out, failed or are tried again. */
async function campaignActivity(db, campaignId, { before = null, limit = 50 } = {}) {
  const rows = await db.prepare(`
    SELECT l.id, l.recipient_email, l.status, l.message, l.created_at, a.email AS sender
    FROM logs l LEFT JOIN accounts a ON a.id = l.account_id
    WHERE l.campaign_id = ? ${before ? 'AND l.id < ?' : ''}
    ORDER BY l.id DESC LIMIT ?
  `).all(campaignId, ...(before ? [before] : []), limit);
  return rows.map((l) => {
    const again = /^Attempt \d+ failed: ([\s\S]*)\. Retrying at (\S+)$/.exec(l.message || '');
    const failed = l.status === 'failed' || l.status === 'retry';
    return {
      id: l.id,
      email: l.recipient_email,
      status: l.status,
      sender: l.sender || null,
      at: isoOrNull(l.created_at),
      reason: failed ? explainSmtpError(again ? again[1] : l.message) : null,
      retry_at: again ? isoOrNull(again[2]) : null,
    };
  });
}

/** One email of a campaign as written. A follow-up without a subject replies to the email before it. */
function emailAt(campaign, steps, number, version = 0) {
  const versions = versionsOf(campaign) || [{}];
  const first = steps.find((s) => Number(s.step_number) === 1) || {};
  const chosen = versions[version % versions.length];
  let email = {
    subject: first.subject || chosen.subject || campaign.subject || '',
    body_html: first.body_html || chosen.body_html || (chosen.subject ? '' : campaign.body_html) || '',
  };
  for (const s of steps) {
    const n = Number(s.step_number);
    if (n > 1 && n <= number) email = { subject: followUpSubject(s.subject, email.subject, true), body_html: s.body_html || '' };
  }
  return email;
}

/** A few of the people a campaign is for: from its queue, else its contact list. */
async function samplePeople(db, campaign, count) {
  const queued = await db.prepare('SELECT recipient_email AS email, fields FROM queue WHERE campaign_id = ? AND COALESCE(step_number, 1) = 1 ORDER BY id LIMIT ?').all(campaign.id, count);
  if (queued.length > 0 || !campaign.contact_list) return queued;
  return db.prepare("SELECT email, fields FROM contacts WHERE list_name = ? AND user_id = ? AND COALESCE(verify_status, '') <> 'invalid' ORDER BY id LIMIT ?")
    .all(campaign.contact_list, campaign.user_id, count);
}

const MADE_UP = [
  { email: 'john@example.com', fields: { first_name: 'John', store_name: 'John’s Shop' } },
  { email: 'jane@example.com', fields: { first_name: 'Jane', store_name: 'Jane’s Boutique' } },
];

/** One email of a campaign as a few of its people get it. Versions take turns, as they do when sending. */
async function campaignPreviews(db, campaign, { number = 1, count = 3 } = {}) {
  const steps = await db.prepare('SELECT * FROM campaign_steps WHERE campaign_id = ? ORDER BY step_number').all(campaign.id);
  const active = await db.prepare("SELECT id, email, display_name FROM accounts WHERE user_id = ? AND status = 'active' ORDER BY id").all(campaign.user_id);
  const chosen = senderIds(campaign);
  const senders = chosen ? active.filter((a) => chosen.includes(Number(a.id))) : active;
  const versions = number === 1 && versionsOf(campaign) ? versionsOf(campaign).length : 1;
  const people = await samplePeople(db, campaign, Math.max(count, versions));
  const shown = people.length > 0 ? people : MADE_UP;

  return Array.from({ length: Math.max(shown.length, versions) }, (_, i) => {
    const person = shown[i % shown.length];
    const sender = senders[i % senders.length] || { email: '', display_name: '' };
    const email = emailAt(campaign, steps, number, i);
    const details = { ...parseFields(person.fields), unsubscribe_link: unsubscribeLink(sender.email || 'you@example.com') };
    return {
      recipient_email: person.email,
      sender_email: sender.email,
      made_up: people.length === 0,
      version: versions > 1 ? (i % versions) + 1 : null,
      subject: personalise(email.subject, person.email, details, sender.display_name),
      body_html: personalise(email.body_html, person.email, details, sender.display_name),
    };
  });
}

module.exports = {
  listCampaigns, campaignSummary, campaignPeople, campaignPerson, campaignActivity, campaignPreviews, samplePeople, emailAt,
};
