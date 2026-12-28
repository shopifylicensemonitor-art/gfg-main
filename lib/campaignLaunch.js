/**
 * lib/campaignLaunch.js — who gets a campaign, from which mailboxes, and what is
 * still missing. The Review screen and Launch both go by launchPlan, so what you
 * are shown is what happens.
 */
const { processNextItem } = require('../scheduler');
const { versionsOf, senderIds } = require('./campaignForm');
const { missingValues } = require('./personalise');
const { nextOpening } = require('./sendingHours');
const { pacingFor, gapBounds } = require('./sendPacing');
const { loadLimits } = require('./limits');
const { recordEvent } = require('./events');
const { senderOf } = require('./mailbox');
const { bouncedAddresses } = require('./bounces');
const logger = require('../logger');

const EMAIL_SHAPE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/;
/** Drafts saved by an earlier version of the app could hold this stand-in text. */
const STAND_IN = /This campaign is ready for editing\./;

const hasText = (html) => /<img\b/i.test(html || '') || String(html || '').replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '').replace(/<[^>]*>|&nbsp;/g, '').trim() !== '';
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

function shuffled(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Who a campaign is for: the emails already queued for it (an import does
 * that), else the people named in the request, else its contact list.
 */
function resolveLaunchRecipientPlan({ existingQueueRows = [], recipients = [], contacts = [] }) {
  const usable = (rows) => (Array.isArray(rows) ? rows : [])
    .map((r) => ({
      recipient_email: (r && (r.recipient_email || r.email || r.recipientEmail)) || '',
      account_id: (r && (r.account_id ?? r.accountId)) ?? null,
      fields: (r && (r.fields ?? r.field_values)) ?? null,
    }))
    .filter((r) => r.recipient_email);
  const queued = usable(existingQueueRows);
  if (queued.length > 0) return { useExistingQueue: true, recipients: queued };
  const named = usable(recipients);
  return { useExistingQueue: false, recipients: named.length > 0 ? named : usable(contacts) };
}

/** Leave out everyone who must not be emailed: opt-outs, invalid or malformed addresses, duplicates. Counts them by reason. */
async function filterSendable(db, userId, recipients) {
  const skipped = { unsubscribed: 0, invalid: 0, malformed: 0, duplicate: 0, total: 0 };
  const optedOut = new Set((await db.prepare('SELECT email FROM suppressions WHERE user_id = ?').all(userId)).map((r) => r.email));
  const invalid = new Set((await db.prepare("SELECT LOWER(email) AS email FROM contacts WHERE user_id = ? AND verify_status = 'invalid'").all(userId)).map((r) => r.email));
  for (const email of await bouncedAddresses(db, userId)) invalid.add(email);
  const seen = new Set();
  const people = [];
  for (const r of recipients) {
    const email = String(r.recipient_email).trim();
    const key = email.toLowerCase();
    const reason = !EMAIL_SHAPE.test(key) ? 'malformed'
      : seen.has(key) ? 'duplicate'
      : optedOut.has(key) ? 'unsubscribed'
      : invalid.has(key) ? 'invalid' : null;
    if (reason) {
      skipped[reason] += 1;
      skipped.total += 1;
    } else {
      seen.add(key);
      people.push({ ...r, recipient_email: email });
    }
  }
  return { people, skipped };
}

function describeSkipped(s) {
  const parts = [];
  if (s.unsubscribed) parts.push(`${s.unsubscribed} unsubscribed`);
  if (s.invalid) parts.push(`${s.invalid} invalid`);
  if (s.malformed) parts.push(`${s.malformed} not an email address`);
  if (s.duplicate) parts.push(`${s.duplicate} duplicate`);
  return parts.join(', ');
}

/** What the first email and the follow-ups still need: a subject or a message is enough. */
function contentProblems(campaign, steps) {
  const problems = [];
  const versions = versionsOf(campaign);
  const first = steps.find((s) => Number(s.step_number) === 1) || {};
  const subject = first.subject || campaign.subject || (versions && versions[0].subject) || '';
  if (versions) {
    versions.forEach((v, i) => {
      if (STAND_IN.test(v.body_html) || (!hasText(v.body_html) && !String(v.subject || '').trim())) problems.push({ step: 'email', message: `Version ${String.fromCharCode(65 + i)} of the first email is empty. Write it or remove it.` });
    });
  } else {
    const html = first.body_html || campaign.body_html;
    if (STAND_IN.test(html) || (!hasText(html) && !subject.trim())) problems.push({ step: 'email', message: 'Write a subject or a message for the first email.' });
  }
  for (const s of steps) {
    const n = Number(s.step_number);
    if (n > 1 && !hasText(s.body_html) && !String(s.subject || '').trim()) problems.push({ step: 'followups', message: `Follow-up ${n - 1} is empty. Write it or remove it.` });
  }
  return problems;
}

/**
 * Everything about launching a campaign: { recipients, skipped, mailboxes,
 * steps, problems }. problems says what is missing, each with the composer step
 * that fixes it; an empty list means it can go.
 */
async function launchPlan(db, campaign, { recipients = [] } = {}) {
  const userId = campaign.user_id;
  const steps = await db.prepare('SELECT * FROM campaign_steps WHERE campaign_id = ? ORDER BY step_number').all(campaign.id);
  const active = await db.prepare("SELECT * FROM accounts WHERE user_id = ? AND status = 'active' ORDER BY id").all(userId);
  const chosen = senderIds(campaign);
  const mailboxes = chosen ? active.filter((a) => chosen.includes(Number(a.id))) : active;

  const contacts = campaign.contact_list
    ? await db.prepare('SELECT email, fields, verify_status FROM contacts WHERE list_name = ? AND user_id = ? ORDER BY id').all(campaign.contact_list, userId)
    : [];
  const queued = await db.prepare("SELECT recipient_email, account_id, fields FROM queue WHERE campaign_id = ? AND status IN ('pending', 'sending') ORDER BY id").all(campaign.id);
  const plan = resolveLaunchRecipientPlan({ existingQueueRows: queued, recipients, contacts });
  const { people, skipped } = await filterSendable(db, userId, plan.recipients);

  const problems = [];
  if (people.length === 0) {
    let message = 'Choose who gets it.';
    if (skipped.total > 0) message = `Nobody here can be emailed: ${describeSkipped(skipped)}.`;
    else if (campaign.contact_list) message = `“${campaign.contact_list}” has no contacts. Add some, or choose another list.`;
    problems.push({ step: 'basics', message });
  }
  if (active.length === 0) problems.push({ step: 'basics', message: 'Connect a mailbox to send from.' });
  else if (mailboxes.length === 0) problems.push({ step: 'basics', message: 'The mailboxes you chose can’t send right now. Choose others, or resume them under Sender Accounts.' });
  problems.push(...contentProblems(campaign, steps));

  return {
    recipients: campaign.send_order === 'random' ? shuffled(people) : people,
    checked: new Map(contacts.map((c) => [String(c.email).trim().toLowerCase(), c.verify_status])),
    skipped, mailboxes, steps, problems,
  };
}

/** Minutes a day a campaign may send. */
function openMinutes(campaign) {
  const [start, end] = [campaign.start_time || '08:00', campaign.end_time || '22:00'].map((t) => {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  });
  return ((end - start + 1440) % 1440) || 1440;
}

/** About how long the first emails take, at each mailbox's pace and limit. */
function howLong(campaign, people, mailboxes, dailySends) {
  if (people === 0 || mailboxes.length === 0) return { sending_days: 0, minutes: 0 };
  const open = openMinutes(campaign);
  const boxes = mailboxes.map((m) => {
    const { min, max } = gapBounds(m);
    const gap = Math.max(1, (min + max) / 120);
    return { gap, perDay: Math.max(1, Math.min(pacingFor(m).todayLimit, Math.floor(open / gap))) };
  });
  const perDay = Math.min(dailySends || Infinity, boxes.reduce((n, b) => n + b.perDay, 0));
  const perMinute = boxes.reduce((n, b) => n + 1 / b.gap, 0);
  return { sending_days: Math.ceil(people / perDay), minutes: Math.round(people / perMinute) };
}

/** What the composer's Review step shows. */
async function reviewCampaign(db, campaign, { now = Date.now(), recipients = [] } = {}) {
  const plan = await launchPlan(db, campaign, { recipients });
  const { dailySends } = await loadLimits(db, campaign.user_id);
  const texts = [...(versionsOf(campaign) || [campaign]), ...plan.steps].flatMap((e) => [e.subject, e.body_html]);
  const howMany = (status) => plan.recipients.filter((r) => (plan.checked.get(r.recipient_email.toLowerCase()) ?? null) === status).length;
  return {
    people: plan.recipients.length,
    skipped: plan.skipped,
    risky: howMany('risky'),
    unchecked: plan.checked.size > 0 ? howMany(null) : 0,
    missing: missingValues(plan.recipients, ...texts),
    senders: plan.mailboxes.map((m) => ({ id: m.id, email: senderOf(m).email, type: m.type })),
    first_send_at: nextOpening(campaign, new Date(now)).toISOString(),
    ...howLong(campaign, plan.recipients.length, plan.mailboxes, dailySends),
    problems: plan.problems,
    // A list that was pasted in: who is left of it after the opt-outs and bad addresses.
    ...(recipients.length > 0 && { emails: plan.recipients.map((r) => r.recipient_email) }),
  };
}

/** Add many rows with few statements: one at a time takes too long on an online database. */
async function insertRows(tx, table, rows) {
  for (let i = 0; i < rows.length; i += 100) {
    const part = rows.slice(i, i + 100);
    const cols = Object.keys(part[0]);
    const row = `(${cols.map(() => '?').join(', ')})`;
    await tx.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES ${part.map(() => row).join(', ')}`).run(...part.flatMap((r) => Object.values(r)));
  }
}

/**
 * Queue a campaign for sending. Launch and Quick Send share this, so both get
 * the same checks. Only a draft can be launched: launching again would email
 * everyone twice. Returns { status, body } for the route to send.
 */
async function launchCampaign(db, { userId, campaignId, recipients = [] }) {
  const campaign = await db.prepare('SELECT * FROM campaigns WHERE id = ? AND user_id = ?').get(campaignId, userId);
  if (!campaign) return { status: 404, body: { error: 'Campaign not found.' } };
  if (campaign.status !== 'draft') {
    const error = campaign.status === 'completed' ? 'This campaign has finished. Duplicate it to send it again.' : 'This campaign has already been launched.';
    return { status: 400, body: { error } };
  }

  const { recipients: people, skipped, mailboxes, steps, problems } = await launchPlan(db, campaign, { recipients });
  if (problems.length > 0) return { status: 400, body: { error: problems[0].message, problems, skipped } };

  const firstStep = steps.find((s) => Number(s.step_number) === 1);
  const versions = (versionsOf(campaign) || [campaign]).length;
  const own = new Set(mailboxes.map((m) => Number(m.id)));
  const nextAt = new Map(); // each mailbox gets its own line, so two mailboxes send twice as fast
  const emails = people.map((r, i) => {
    // Each mailbox sends one round of all versions, then the next takes over: with
    // one email each, two mailboxes would send the same version every time.
    const inTurn = mailboxes[Math.floor(i / versions) % mailboxes.length];
    // A mailbox named for this person counts only if the campaign may use it.
    const mailboxId = Number(own.has(Number(r.account_id)) ? r.account_id : inTurn.id);
    const at = nextAt.get(mailboxId) ?? Date.now();
    // 30 to 90 seconds apart; the mailbox's own pace applies on top.
    nextAt.set(mailboxId, at + (30 + Math.floor(Math.random() * 61)) * 1000);
    return {
      campaign_id: campaign.id, recipient_email: r.recipient_email, account_id: mailboxId, status: 'pending', scheduled_at: new Date(at).toISOString(),
      fields: r.fields == null || typeof r.fields === 'string' ? r.fields ?? null : JSON.stringify(r.fields),
      step_number: 1, campaign_step_id: firstStep ? firstStep.id : null, user_id: userId,
    };
  });

  const launched = await db.transaction(async (tx) => {
    // Two clicks at once: only the first one launches.
    const claimed = await tx.prepare("UPDATE campaigns SET status = 'sending', total_contacts = ?, sent_count = 0, failed_count = 0 WHERE id = ? AND status = 'draft'").run(people.length, campaign.id);
    if (!claimed.changes) return false;
    await tx.prepare('DELETE FROM queue WHERE campaign_id = ?').run(campaign.id);
    await tx.prepare('DELETE FROM campaign_recipients WHERE campaign_id = ?').run(campaign.id);
    await insertRows(tx, 'campaign_recipients', people.map((r) => ({ campaign_id: campaign.id, recipient_email: r.recipient_email, status: 'active', current_step: 1 })));
    await insertRows(tx, 'queue', emails);
    return true;
  })();
  if (!launched) return { status: 400, body: { error: 'This campaign has already been launched.' } };
  await recordEvent(db, userId, 'campaign.launched', `${campaign.name} (${people.length} recipients)`);

  let processingError = null;
  try {
    await processNextItem({ userId });
  } catch (err) {
    processingError = err && err.message ? err.message : String(err);
    logger.warn({ err, campaignId }, 'Launch queued campaign but immediate processing failed');
  }

  const skippedNote = skipped.total ? ` Skipped ${skipped.total} (${describeSkipped(skipped)}).` : '';
  return {
    status: 200,
    body: {
      success: true,
      campaign_id: Number(campaign.id),
      message: `Going to ${plural(people.length, 'person', 'people')}, from ${plural(mailboxes.length, 'mailbox', 'mailboxes')}.${skippedNote}`,
      processing_started: !processingError,
      processing_error: processingError,
      recipients_count: people.length,
      accounts_count: mailboxes.length,
      skipped,
    },
  };
}

module.exports = { resolveLaunchRecipientPlan, contentProblems, reviewCampaign, launchCampaign, insertRows, hasText };
