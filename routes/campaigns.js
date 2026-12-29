/**
 * routes/campaigns.js — make campaigns, launch them, and see how they do.
 *
 *   GET    /api/campaigns                  every campaign with its numbers
 *   POST   /api/campaigns                  make a draft (it may be half-finished)
 *   POST   /api/campaigns/create-from-csv  make a draft with its people
 *   POST   /api/campaigns/quick-send       a one-off email to a pasted list; /review and /test come before it
 *   GET    /api/campaigns/:id/form         a campaign as the composer edits it
 *   PUT    /api/campaigns/:id              save changes to a draft or paused campaign
 *   DELETE /api/campaigns/:id
 *   POST   /api/campaigns/:id/duplicate    a new draft with the same emails and settings
 *   GET    /api/campaigns/:id/review       who gets it and what is still missing
 *   POST   /api/campaigns/:id/test         send yourself one of its emails
 *   POST   /api/campaigns/:id/launch, /pause, /resume
 *   POST   /api/campaigns/:id/retry-processing  send what is due right now
 *   POST   /api/campaigns/:id/retry-all         put failed emails back in line
 *   GET    /api/campaigns/:id/summary, /preview, /activity
 *   GET    /api/campaigns/:id/recipients, /recipients/:email
 *   POST   /api/campaigns/:id/recipients/status  mark someone replied or unsubscribed
 */
const express = require('express');
const { getDb } = require('../db');
const logger = require('../logger');
const { processNextItem, completeCampaignIfNoActiveQueue } = require('../scheduler');
const { ownerId, requireOwned } = require('../lib/ownership');
const { recordEvent } = require('../lib/events');
const { explainSmtpError } = require('../lib/smtpConfig');
const { optOut } = require('../lib/unsubscribe');
const { resolveTestTarget, sendTest } = require('../lib/testSend');
const { cleanCampaign, cleanSteps, saveSteps, shareOut, campaignFormOf, senderIds, EDITABLE } = require('../lib/campaignForm');
const { contentProblems, reviewCampaign, launchCampaign, insertRows, hasText } = require('../lib/campaignLaunch');
const { listCampaigns, campaignSummary, campaignPeople, campaignPerson, campaignActivity, campaignPreviews, samplePeople, emailAt } = require('../lib/campaignProgress');

const router = express.Router();

// Every /:id route below works only on a campaign the signed-in user owns.
router.param('id', requireOwned('campaigns', { notFound: 'Campaign not found.' }));

class Refused extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** A route: what fn returns is the answer. A Refused error tells the user what to do instead. */
const route = (fn) => async (req, res) => {
  try {
    res.json(await fn(await getDb(), req));
  } catch (err) {
    if (!err.status) logger.error({ err, route: req.route.path }, 'Campaign route failed');
    res.status(err.status || 500).json({ error: err.message });
  }
};

/** A route for one campaign: fn gets its row. */
const forCampaign = (fn) => route(async (db, req) => fn(db, await db.prepare('SELECT * FROM campaigns WHERE id = ?').get(req.params.id), req));

const stepsOf = (db, id) => db.prepare('SELECT * FROM campaign_steps WHERE campaign_id = ? ORDER BY step_number').all(id);
const whole = (value, usual, most) => Math.min(most, Math.max(0, parseInt(value, 10) || usual));

async function listSize(db, userId, list) {
  if (!list) return 0;
  return Number((await db.prepare('SELECT COUNT(*) AS n FROM contacts WHERE list_name = ? AND user_id = ?').get(list, userId)).n);
}

/** Only the user's own mailboxes can be chosen; the ones that can send right now come back. */
async function chosenMailboxes(db, userId, value) {
  const own = await db.prepare('SELECT id, status FROM accounts WHERE user_id = ? ORDER BY id').all(userId);
  const wanted = senderIds({ sender_ids: value });
  if (wanted && !wanted.every((id) => own.some((a) => Number(a.id) === id))) throw new Refused('Choose from your own mailboxes.');
  return own.filter((a) => a.status === 'active' && (!wanted || wanted.includes(Number(a.id)))).map((a) => Number(a.id));
}

/** Check what the composer sends: the values to store and the follow-ups. */
async function readCampaign(db, req) {
  const { values, steps, error } = cleanCampaign(req.body);
  if (error) throw new Refused(error);
  if (values.sender_ids) await chosenMailboxes(db, ownerId(req), values.sender_ids);
  return { values, steps };
}

/** Add a draft with its follow-ups, and with its people when they come along. Returns its id. */
async function addDraft(db, userId, values, { steps = [], people = null } = {}) {
  const row = { subject: '', body_html: '', body_plain: '', contact_list: '', ...values, status: 'draft', user_id: userId };
  row.total_contacts = people ? people.length : await listSize(db, userId, row.contact_list);
  const cols = Object.keys(row);
  return db.transaction(async (tx) => {
    const added = await tx.prepare(`INSERT INTO campaigns (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...Object.values(row));
    const id = Number(added.lastInsertRowid);
    await saveSteps(tx, id, steps);
    const now = new Date().toISOString();
    await insertRows(tx, 'queue', (people || []).map(({ email, ...fields }) => ({
      campaign_id: id, recipient_email: String(email), status: 'pending', scheduled_at: now, fields: JSON.stringify(fields), user_id: userId,
    })));
    return id;
  })();
}

router.get('/', route((db, req) => listCampaigns(db, ownerId(req))));

router.post('/', route(async (db, req) => {
  const { values, steps } = await readCampaign(db, req);
  if (!values.name) throw new Refused('Give the campaign a name.');
  const id = await addDraft(db, ownerId(req), values, { steps: steps || [] });
  await recordEvent(db, ownerId(req), 'campaign.created', values.name);
  return { success: true, id, step_ids: (await stepsOf(db, id)).map((s) => s.id) };
}));

/**
 * Make a draft from rows of a spreadsheet, for scripts that add campaigns.
 * Body: { name, subjects, html_template, recipients: [{ email, ...fields }], account_id? }.
 * Several subjects take turns.
 */
router.post('/create-from-csv', route(async (db, req) => {
  const { subjects = [], html_template = '', recipients, account_id, ...rest } = req.body || {};
  const people = (Array.isArray(recipients) ? recipients : []).filter((r) => r && r.email);
  if (!rest.name || people.length === 0) throw new Refused('Campaign name and recipients array are required.');
  const lines = [].concat(subjects).map(String).filter((s) => s.trim());
  const mailbox = await db.prepare("SELECT id FROM accounts WHERE id = ? AND user_id = ? AND status = 'active'").get(Number(account_id) || 0, ownerId(req));
  const { values, error } = cleanCampaign({
    ...rest,
    subject: lines[0] || '',
    body_html: html_template,
    contact_list: rest.contact_list || `csv-${Date.now()}`,
    ...(lines.length > 1 && { content_mode: 'rotation', content_variations: lines.map((subject) => ({ subject, body_html: html_template })) }),
    ...(mailbox && { sender_ids: [mailbox.id] }),
  });
  if (error) throw new Refused(error);
  const id = await addDraft(db, ownerId(req), values, { people });
  return { success: true, campaign_id: id, message: `Campaign "${values.name}" created with ${people.length} recipients queued (draft mode).` };
}));

const QUICK_MOST = 5000;
const NOTHING_WRITTEN = 'Write a subject or a message first.';

/** What Quick Send asks for: the campaign it becomes, and its people. */
async function readQuickSend(db, req) {
  const { recipients, account_id, start_time = '00:00', end_time = '23:59', ...rest } = req.body || {};
  const people = (Array.isArray(recipients) ? recipients : []).filter((r) => r && r.email)
    .map(({ email, ...fields }) => ({ email: String(email), fields: Object.keys(fields).length ? JSON.stringify(fields) : null }));
  const line = String(rest.subject || '').trim();
  // Chosen mailboxes are the campaign's own: if none of them can send, it says so instead of using another one.
  const sender_ids = rest.sender_ids ?? (account_id ? [account_id] : null);
  const { values, error } = cleanCampaign({
    subject: line, body_html: rest.body_html, start_time, end_time, sender_ids,
    ...(rest.time_zone && { time_zone: rest.time_zone }),
    name: `Quick send: ${line.slice(0, 80) || 'no subject'}`,
  });
  if (error) throw new Refused(error);
  if (values.sender_ids) await chosenMailboxes(db, ownerId(req), values.sender_ids);
  return { values, people };
}

/**
 * Quick Send: a one-off email to a pasted list, sent through the normal
 * campaign path (your mailboxes, sending hours, pacing, opt-outs). Named after
 * its subject so it is easy to find later.
 * Body: { subject, body_html, recipients: [{ email, ...fields }], sender_ids?, start_time?, end_time?, time_zone? }
 */
router.post('/quick-send', async (req, res) => {
  try {
    const db = await getDb();
    const userId = ownerId(req);
    const { values, people } = await readQuickSend(db, req);
    if (!values.subject && !hasText(values.body_html)) throw new Refused(NOTHING_WRITTEN);
    if (people.length === 0) throw new Refused('Add at least one recipient.');
    if (people.length > QUICK_MOST) throw new Refused('Quick Send takes up to 5,000 recipients. Use a campaign for more.');

    const campaignId = await addDraft(db, userId, { ...values, contact_list: `quick-send-${Date.now()}` });
    const { status, body } = await launchCampaign(db, { userId, campaignId, recipients: people });
    if (status !== 200) {
      // Nothing was queued: don't leave an empty draft behind.
      await db.prepare("DELETE FROM campaigns WHERE id = ? AND user_id = ? AND status = 'draft'").run(campaignId, userId);
    }
    res.status(status).json(body);
  } catch (err) {
    if (!err.status) logger.error({ err }, 'Quick Send failed');
    res.status(err.status || 500).json({ error: err.message });
  }
});

/** Before it goes: who can be emailed, what is missing and how long it takes. Nothing is saved. */
router.post('/quick-send/review', route(async (db, req) => {
  const { values, people } = await readQuickSend(db, req);
  if (people.length === 0) throw new Refused('Add at least one recipient.');
  if (people.length > 2 * QUICK_MOST) throw new Refused('That’s too many people at once. Save them as a list and use a campaign.');
  return reviewCampaign(db, { ...values, id: 0, user_id: ownerId(req), contact_list: '' }, { recipients: people });
}));

/** Send yourself the email on the screen: { subject, body_html, account_id?, to?, fields? }. */
router.post('/quick-send/test', route(async (db, req) => {
  const { subject, body_html, account_id, to, fields } = req.body || {};
  const target = await resolveTestTarget(db, req, { accountId: account_id, to });
  if (!String(subject || '').trim() && !hasText(body_html)) throw new Refused(NOTHING_WRITTEN);
  const sent = await sendTest(target.account, { to: target.to, subject: String(subject || ''), html: String(body_html || ''), fields: fields && typeof fields === 'object' ? fields : null });
  return { success: true, message: `Test sent to ${sent.to} from ${sent.from}.`, ...sent };
}));

/** The composer's shape for one campaign: the same shape create and edit accept. */
router.get('/:id/form', forCampaign(async (db, c) => ({
  ...campaignFormOf(c, await stepsOf(db, c.id)),
  samples: await samplePeople(db, c, 5),
})));

/**
 * Save changes. While a campaign is paused its people and their order stay as
 * they are, and its emails can't be left empty: they go out on resume.
 */
router.put('/:id', forCampaign(async (db, c, req) => {
  if (c.status === 'sending') throw new Refused('Pause the campaign to change it.');
  if (!EDITABLE.includes(c.status)) throw new Refused('This campaign has finished. Duplicate it to make changes.');
  const { values, steps } = await readCampaign(db, req);

  let moveTo = null;
  if (c.status === 'paused') {
    delete values.contact_list;
    delete values.send_order;
    const [problem] = contentProblems({ ...c, ...values }, steps || await stepsOf(db, c.id));
    if (problem) throw new Refused(problem.message);
    if (values.sender_ids !== undefined && values.sender_ids !== c.sender_ids) {
      moveTo = await chosenMailboxes(db, c.user_id, values.sender_ids);
      if (moveTo.length === 0) throw new Refused('The mailboxes you chose can’t send right now. Choose others, or resume them under Sender Accounts.');
    }
  }
  const newList = values.contact_list !== undefined && values.contact_list !== c.contact_list;
  if (newList) values.total_contacts = await listSize(db, c.user_id, values.contact_list);

  await db.transaction(async (tx) => {
    const cols = Object.keys(values);
    // Launched or resumed in another tab meanwhile: leave it alone.
    const saved = await tx.prepare(`UPDATE campaigns SET ${[...cols.map((k) => `${k} = ?`), 'status = status'].join(', ')} WHERE id = ? AND status = ?`).run(...Object.values(values), c.id, c.status);
    if (!saved.changes) throw new Refused('This campaign was started meanwhile. Pause it to change it.');
    if (steps) await saveSteps(tx, c.id, steps);
    // An imported draft has its people waiting already; another list replaces them.
    if (newList) await tx.prepare('DELETE FROM queue WHERE campaign_id = ?').run(c.id);
    if (moveTo) await shareOut(tx, c.id, moveTo, "status = 'pending' AND COALESCE(step_number, 1) = 1");
  })();
  return { success: true, id: c.id, step_ids: (await stepsOf(db, c.id)).map((s) => s.id) };
}));

router.delete('/:id', forCampaign(async (db, c) => {
  await db.transaction(async (tx) => {
    for (const table of ['queue', 'campaign_recipients', 'campaign_steps']) {
      await tx.prepare(`DELETE FROM ${table} WHERE campaign_id = ?`).run(c.id);
    }
    await tx.prepare('DELETE FROM campaigns WHERE id = ?').run(c.id);
  })();
  await recordEvent(db, c.user_id, 'campaign.deleted', c.name);
  return { success: true };
}));

/** A new draft with the same emails and settings. It keeps the contact list if that still has people. */
router.post('/:id/duplicate', forCampaign(async (db, c) => {
  const { subject, body_html, steps } = campaignFormOf(c, await stepsOf(db, c.id));
  const people = await listSize(db, c.user_id, c.contact_list);
  const kept = ['start_time', 'end_time', 'time_zone', 'send_days', 'sender_ids', 'send_order', 'content_mode', 'content_variations', 'delay_seconds'];
  const values = {
    ...Object.fromEntries(kept.map((key) => [key, c[key]])),
    name: `${c.name.slice(0, 190)} (copy)`, subject, body_html, contact_list: people > 0 ? c.contact_list : '',
  };
  const id = await addDraft(db, c.user_id, values, { steps: cleanSteps(steps.map((s) => ({ ...s, id: null }))) });
  await recordEvent(db, c.user_id, 'campaign.created', values.name);
  return { success: true, id, name: values.name, people };
}));

router.get('/:id/review', forCampaign((db, c) => reviewCampaign(db, c)));

/**
 * Send yourself one email of the campaign: { step_number?, version?, account_id?,
 * to? }, or the text on the screen with { subject, body_html } before it is
 * saved. Placeholders are filled from the first person who gets the campaign.
 */
router.post('/:id/test', forCampaign(async (db, c, req) => {
  const { account_id, to, step_number, version, subject, body_html } = req.body || {};
  const target = await resolveTestTarget(db, req, { accountId: account_id, to });
  const steps = await stepsOf(db, c.id);
  const n = parseInt(step_number, 10) || 1;
  if (body_html === undefined && n > 1 && !steps.some((s) => Number(s.step_number) === n)) throw new Refused(`This campaign has no step ${n}.`);
  const email = body_html === undefined ? emailAt(c, steps, n, whole(version, 0, 25)) : { subject: String(subject || ''), body_html: String(body_html) };
  if (!String(email.subject || '').trim() && !hasText(email.body_html)) throw new Refused(NOTHING_WRITTEN);
  const [person] = await samplePeople(db, c, 1);
  const sent = await sendTest(target.account, { to: target.to, subject: email.subject, html: email.body_html, fields: person ? person.fields : null });
  return { success: true, message: `Test sent to ${sent.to} from ${sent.from}.`, ...sent };
}));

router.post('/:id/launch', async (req, res) => {
  try {
    const { status, body } = await launchCampaign(await getDb(), {
      userId: ownerId(req),
      campaignId: req.params.id,
      recipients: req.body?.recipients || req.body?.contacts || [],
    });
    res.status(status).json(body);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/pause', forCampaign(async (db, c) => {
  const { changes } = await db.prepare("UPDATE campaigns SET status = 'paused' WHERE id = ? AND status = 'sending'").run(c.id);
  if (!changes && c.status !== 'paused') throw new Refused('Only a campaign that is sending can be paused.');
  return { success: true };
}));

/** Resume a paused campaign. What came due while it was paused is due from now, not overdue. */
router.post('/:id/resume', forCampaign(async (db, c) => {
  if (c.status === 'sending') return { success: true };
  if (c.status !== 'paused') throw new Refused('Only a paused campaign can be resumed.');
  const now = new Date().toISOString();
  await db.prepare("UPDATE queue SET scheduled_at = ? WHERE campaign_id = ? AND status = 'pending' AND scheduled_at < ?").run(now, c.id, now);
  await db.prepare("UPDATE campaigns SET status = 'sending' WHERE id = ? AND status = 'paused'").run(c.id);
  await completeCampaignIfNoActiveQueue(db, c.id);
  return { success: true };
}));

const waitingIn = async (db, id) => Number((await db.prepare("SELECT COUNT(*) AS n FROM queue WHERE campaign_id = ? AND status IN ('pending', 'sending')").get(id)).n);

/** Send what this campaign has due right now, and say how it went. */
async function sendDue(db, c) {
  let result = { sent: 0, failed: 0, error: null };
  let problem = null;
  try {
    result = await processNextItem({ userId: c.user_id, campaignId: c.id });
  } catch (err) {
    problem = err && err.message ? err.message : String(err);
    logger.warn({ err, campaignId: c.id }, 'Sending what is due failed');
  }
  return {
    success: true,
    processing_started: !problem,
    processing_error: problem,
    sent: result.sent,
    failed: result.failed,
    send_error: result.error ? explainSmtpError(result.error) : null,
    waiting: await waitingIn(db, c.id),
  };
}

router.post('/:id/retry-processing', forCampaign(async (db, c) => {
  if (c.status !== 'sending') throw new Refused('This campaign isn’t sending.');
  if (await waitingIn(db, c.id) === 0) throw new Refused('Nothing is waiting to go out in this campaign.');
  return sendDue(db, c);
}));

/**
 * Put this campaign's failed emails back in line with fresh tries. Ones whose
 * mailbox was removed go out from another. Ones that may have gone out already
 * are left out. A paused campaign stays paused.
 */
router.post('/:id/retry-all', forCampaign(async (db, c) => {
  if (c.status === 'draft') throw new Refused('Launch the campaign first.');
  let maybeSent = 0;
  const requeued = await db.transaction(async (tx) => {
    await shareOut(tx, c.id, await chosenMailboxes(tx, c.user_id, c.sender_ids), "status = 'failed' AND (account_id IS NULL OR account_id NOT IN (SELECT id FROM accounts))");
    const { changes } = await tx.prepare("UPDATE queue SET status = 'pending', retry_count = 0, error = NULL, scheduled_at = ? WHERE campaign_id = ? AND status = 'failed' AND sent_message_id IS NULL").run(new Date().toISOString(), c.id);
    const left = await tx.prepare("SELECT COUNT(*) AS n FROM queue WHERE campaign_id = ? AND status = 'failed'").get(c.id);
    maybeSent = Number(left.n);
    if (changes > 0) await tx.prepare("UPDATE campaigns SET failed_count = ?, status = CASE WHEN status = 'completed' THEN 'sending' ELSE status END WHERE id = ?").run(maybeSent, c.id);
    return changes;
  })();
  if (!requeued && maybeSent) throw new Refused('These emails may have gone out already, so they aren’t sent again.');
  if (!requeued) throw new Refused('No email in this campaign has failed.');
  return { requeued, ...(await sendDue(db, c)) };
}));

router.get('/:id/summary', forCampaign((db, c) => campaignSummary(db, c)));

router.get('/:id/preview', forCampaign((db, c, req) => campaignPreviews(db, c, {
  number: whole(req.query.step, 1, 100),
  count: whole(req.query.count, 3, 10),
})));

router.get('/:id/activity', forCampaign((db, c, req) => campaignActivity(db, c.id, {
  before: whole(req.query.before, 0, Number.MAX_SAFE_INTEGER),
  limit: whole(req.query.limit, 50, 200),
})));

router.get('/:id/recipients', forCampaign((db, c, req) => campaignPeople(db, c.id, {
  search: String(req.query.q || ''),
  state: String(req.query.status || ''),
  limit: whole(req.query.limit, 50, 200),
  offset: whole(req.query.offset, 0, Number.MAX_SAFE_INTEGER),
})));

router.get('/:id/recipients/:email', forCampaign(async (db, c, req) => {
  const person = await campaignPerson(db, c.id, req.params.email);
  if (!person) throw new Refused('This person isn’t in the campaign.', 404);
  return person;
}));

/** Someone replied (they get no more of this campaign) or wants no more emails at all. */
router.post('/:id/recipients/status', forCampaign(async (db, c, req) => {
  const { email, status } = req.body || {};
  if (!['replied', 'unsubscribed'].includes(status)) throw new Refused('Someone can be marked as replied or unsubscribed.');
  const address = String(email || '').toLowerCase();
  const { changes } = await db.prepare('UPDATE campaign_recipients SET status = ? WHERE campaign_id = ? AND LOWER(recipient_email) = ?').run(status, c.id, address);
  if (!changes) throw new Refused('This person isn’t in the campaign.', 404);
  if (status === 'unsubscribed') await optOut(db, c.user_id, address, 'manual');
  else await db.prepare("DELETE FROM queue WHERE campaign_id = ? AND LOWER(recipient_email) = ? AND status = 'pending'").run(c.id, address);
  await completeCampaignIfNoActiveQueue(db, c.id);
  return { success: true };
}));

module.exports = router;
