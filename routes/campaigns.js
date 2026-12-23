/**
 * routes/campaigns.js — Campaign CRUD + launch logic.
 *
 * Endpoints:
 *   GET    /api/campaigns           → List all campaigns
 *   GET    /api/campaigns/:id       → Get single campaign
 *   POST   /api/campaigns           → Create campaign
 *   PUT    /api/campaigns/:id       → Update campaign
 *   DELETE /api/campaigns/:id       → Delete campaign
 *   POST   /api/campaigns/:id/launch → Launch campaign (populate queue)
 *   POST   /api/campaigns/:id/pause  → Pause a running campaign
 *   POST   /api/campaigns/:id/resume → Resume a paused campaign
 */

const express = require('express');
const router = express.Router();
const { getDb } = require('../db');
const logger = require('../logger');
const { processNextItem, personalise, completeCampaignIfNoActiveQueue } = require('../scheduler');
const { ownerId, requireOwned } = require('../lib/ownership');
const { recordEvent } = require('../lib/events');
const { explainSmtpError } = require('../lib/smtpConfig');

// Every /:id route below works only on a campaign the signed-in user owns.
router.param('id', requireOwned('campaigns', { notFound: 'Campaign not found.' }));

/** The user's active mailbox ids, for spreading a campaign across them. */
async function activeAccountsOf(db, userId) {
  return db.prepare("SELECT id FROM accounts WHERE user_id = ? AND status = 'active' ORDER BY id").all(userId);
}

function createDefaultCampaignContent(subject, bodyHtml, bodyPlain) {
  const normalizedSubject = typeof subject === 'string' && subject.trim() ? subject.trim() : 'Untitled campaign';
  const normalizedBodyHtml = typeof bodyHtml === 'string' && bodyHtml.trim()
    ? bodyHtml.trim()
    : '<p>This campaign is ready for editing.</p><p>Replace this placeholder content with your outreach message.</p>';
  const normalizedBodyPlain = typeof bodyPlain === 'string' && bodyPlain.trim()
    ? bodyPlain.trim()
    : 'This campaign is ready for editing. Replace this placeholder content with your outreach message.';

  return {
    subject: normalizedSubject,
    body_html: normalizedBodyHtml,
    body_plain: normalizedBodyPlain,
  };
}

function resolveLaunchRecipientPlan({ existingQueueRows = [], recipients = [], contacts = [] }) {
  const normalizedExistingRows = Array.isArray(existingQueueRows) ? existingQueueRows : [];
  if (normalizedExistingRows.length > 0) {
    return {
      useExistingQueue: true,
      recipients: normalizedExistingRows
        .map((row) => {
          if (!row) return null;
          const recipientEmail = row.recipient_email || row.email || row.recipientEmail || '';
          if (!recipientEmail) return null;
          return {
            recipient_email: recipientEmail,
            account_id: row.account_id ?? row.accountId ?? null,
            fields: row.fields ?? row.field_values ?? null,
          };
        })
        .filter(Boolean),
    };
  }

  const normalizedRecipients = Array.isArray(recipients) ? recipients : [];
  const normalizedContacts = Array.isArray(contacts) ? contacts : [];

  const resolvedRecipients = normalizedRecipients.length > 0
    ? normalizedRecipients.map((recipient) => {
        const recipientEmail = recipient?.recipient_email || recipient?.email || recipient?.recipientEmail || '';
        if (!recipientEmail) return null;
        return {
          recipient_email: recipientEmail,
          account_id: recipient?.account_id ?? recipient?.accountId ?? null,
          fields: recipient?.fields ?? recipient?.field_values ?? null,
        };
      }).filter(Boolean)
    : normalizedContacts.map((contact) => {
        const recipientEmail = contact?.recipient_email || contact?.email || contact?.recipientEmail || '';
        if (!recipientEmail) return null;
        return {
          recipient_email: recipientEmail,
          account_id: contact?.account_id ?? contact?.accountId ?? null,
          fields: contact?.fields ?? contact?.field_values ?? null,
        };
      }).filter(Boolean);

  return {
    useExistingQueue: false,
    recipients: resolvedRecipients,
  };
}

router.createDefaultCampaignContent = createDefaultCampaignContent;
router.resolveLaunchRecipientPlan = resolveLaunchRecipientPlan;

function shuffleArray(array) {
  const copy = Array.isArray(array) ? [...array] : [];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** List all campaigns. */
router.get('/', async (req, res) => {
  try {
    const db = await getDb();
    const campaigns = await db.prepare(`
      SELECT c.*,
             COALESCE(SUM(q.opens_count), 0) as total_opens,
             COALESCE(SUM(q.clicks_count), 0) as total_clicks
      FROM campaigns c
      LEFT JOIN queue q ON c.id = q.campaign_id
      WHERE c.user_id = ?
      GROUP BY c.id
      ORDER BY c.created_at DESC
    `).all(ownerId(req));
    res.json(campaigns);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Get single campaign with stats. */
router.get('/:id', async (req, res) => {
  try {
    const db = await getDb();
    const campaign = await db.prepare('SELECT * FROM campaigns WHERE id = ?').get(req.params.id);
    if (!campaign) return res.status(404).json({ error: 'Not found.' });

    // Attach steps
    const steps = await db.prepare('SELECT * FROM campaign_steps WHERE campaign_id = ? ORDER BY step_number ASC').all(req.params.id);
    campaign.steps = steps || [];

    // Attach queue stats
    const stats = await db.prepare(`
      SELECT status, COUNT(*) as count
      FROM queue WHERE campaign_id = ?
      GROUP BY status
    `).all(req.params.id);

    campaign.queue_stats = {};
    stats.forEach(s => { campaign.queue_stats[s.status] = s.count; });

    // Attach tracking totals
    const trackingRow = await db.prepare(`
      SELECT COALESCE(SUM(opens_count), 0) as total_opens,
             COALESCE(SUM(clicks_count), 0) as total_clicks
      FROM queue WHERE campaign_id = ?
    `).get(req.params.id);

    campaign.total_opens = trackingRow ? trackingRow.total_opens : 0;
    campaign.total_clicks = trackingRow ? trackingRow.total_clicks : 0;

    res.json(campaign);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Follow-up steps as the composer sends them: numbered 1..n in order, with a
 * whole-number wait in seconds (default one day). Same rules for create and edit.
 */
function cleanSteps(steps) {
  if (!Array.isArray(steps)) return null;
  return steps
    .filter((s) => s && typeof s === 'object')
    .sort((a, b) => (Number(a.step_number) || 0) - (Number(b.step_number) || 0))
    .slice(0, 20)
    .map((s, i) => {
      const delay = parseInt(s.delay_seconds, 10);
      return {
        step_number: i + 1,
        subject: typeof s.subject === 'string' ? s.subject : '',
        body_html: typeof s.body_html === 'string' ? s.body_html : '',
        body_plain: typeof s.body_plain === 'string' ? s.body_plain : '',
        delay_seconds: Number.isInteger(delay) && delay >= 0 ? delay : 86400,
      };
    });
}

/** The composer's shape for one campaign: the same shape create and edit accept. */
router.get('/:id/form', async (req, res) => {
  try {
    const db = await getDb();
    const c = await db.prepare('SELECT * FROM campaigns WHERE id = ?').get(req.params.id);
    const steps = await db.prepare('SELECT step_number, subject, body_html, body_plain, delay_seconds FROM campaign_steps WHERE campaign_id = ? ORDER BY step_number').all(req.params.id);
    let variations = null;
    try { variations = c.content_variations ? JSON.parse(c.content_variations) : null; } catch (_) { variations = null; }
    res.json({
      id: c.id,
      status: c.status,
      editable: c.status !== 'sending',
      name: c.name,
      subject: c.subject,
      body_html: c.body_html,
      body_plain: c.body_plain,
      contact_list: c.contact_list,
      delay_seconds: c.delay_seconds,
      start_time: c.start_time,
      end_time: c.end_time,
      content_mode: c.content_mode || 'single',
      content_variations: variations,
      send_order: c.send_order || 'series',
      steps,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** What happened in a campaign, per follow-up step and overall. */
router.get('/:id/summary', async (req, res) => {
  try {
    const db = await getDb();
    const id = req.params.id;
    const c = await db.prepare('SELECT id, name, status, contact_list, total_contacts, created_at FROM campaigns WHERE id = ?').get(id);
    const steps = await db.prepare('SELECT step_number, subject, delay_seconds FROM campaign_steps WHERE campaign_id = ? ORDER BY step_number').all(id);
    const perStep = await db.prepare(`
      SELECT COALESCE(step_number, 1) AS step_number,
             SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent,
             SUM(CASE WHEN status IN ('pending', 'sending') THEN 1 ELSE 0 END) AS waiting,
             SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
             SUM(CASE WHEN COALESCE(opens_count, 0) > 0 THEN 1 ELSE 0 END) AS opened,
             SUM(CASE WHEN COALESCE(clicks_count, 0) > 0 THEN 1 ELSE 0 END) AS clicked
      FROM queue WHERE campaign_id = ?
      GROUP BY COALESCE(step_number, 1)
    `).all(id);
    const people = await db.prepare('SELECT status, COUNT(*) AS n FROM campaign_recipients WHERE campaign_id = ? GROUP BY status').all(id);

    const byStep = new Map(perStep.map((r) => [Number(r.step_number), r]));
    const numbers = new Set([...steps.map((s) => Number(s.step_number)), ...byStep.keys()]);
    if (numbers.size === 0) numbers.add(1);
    const stepRows = [...numbers].sort((a, b) => a - b).map((n) => {
      const def = steps.find((s) => Number(s.step_number) === n) || {};
      const r = byStep.get(n) || {};
      return {
        step_number: n,
        subject: def.subject || (n === 1 ? c.name : ''),
        delay_seconds: def.delay_seconds ?? null,
        sent: Number(r.sent) || 0,
        waiting: Number(r.waiting) || 0,
        failed: Number(r.failed) || 0,
        opened: Number(r.opened) || 0,
        clicked: Number(r.clicked) || 0,
      };
    });
    const recipients = Object.fromEntries(people.map((p) => [p.status, Number(p.n) || 0]));
    const sum = (k) => stepRows.reduce((t, s) => t + s[k], 0);
    res.json({
      campaign: c,
      steps: stepRows,
      recipients,
      totals: {
        people: Object.values(recipients).reduce((a, b) => a + b, 0),
        sent: sum('sent'),
        waiting: sum('waiting'),
        failed: sum('failed'),
        opened: sum('opened'),
        clicked: sum('clicked'),
        replied: recipients.replied || 0,
        unsubscribed: recipients.unsubscribed || 0,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Send yourself a test of one step: { account_id?, to?, step_number? }.
 * Placeholders are filled from the first contact in the campaign's list.
 */
router.post('/:id/test', async (req, res) => {
  try {
    const db = await getDb();
    const { resolveTestTarget, sendTest } = require('../lib/testSend');
    const { account, to } = await resolveTestTarget(db, req, { accountId: req.body?.account_id, to: req.body?.to });
    const c = await db.prepare('SELECT * FROM campaigns WHERE id = ?').get(req.params.id);
    const n = parseInt(req.body?.step_number, 10) || 1;
    const step = await db.prepare('SELECT subject, body_html FROM campaign_steps WHERE campaign_id = ? AND step_number = ?').get(req.params.id, n);
    if (n > 1 && !step) return res.status(400).json({ error: `This campaign has no step ${n}.` });
    const sample = await db.prepare('SELECT fields FROM contacts WHERE list_name = ? AND user_id = ? ORDER BY id LIMIT 1').get(c.contact_list, ownerId(req));
    const subject = (step && step.subject) || (n > 1 ? `Re: ${c.subject}` : c.subject);
    const html = (step && step.body_html) || c.body_html;
    const sent = await sendTest(account, { to, subject, html, fields: sample ? sample.fields : null });
    res.json({ success: true, message: `Test sent to ${sent.to} from ${sent.from}.`, ...sent });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

/** Create a new campaign. */
router.post('/', async (req, res) => {
  const {
    name, subject, body_html, body_plain,
    contact_list, delay_seconds = 30,
    start_time = '08:00', end_time = '22:00',
    content_variations, content_mode = 'single',
    send_order = 'series',
    steps
  } = req.body;

  if (!name) {
    return res.status(400).json({ error: 'Campaign name is required.' });
  }

  try {
    const db = await getDb();
    const resolvedContactList = contact_list || `campaign-${Date.now()}`;
    const content = createDefaultCampaignContent(subject, body_html, body_plain);

    // Count contacts in the specified list when one is provided.
    const userId = ownerId(req);
    const countRow = resolvedContactList
      ? await db.prepare('SELECT COUNT(*) as total FROM contacts WHERE list_name = ? AND user_id = ?').get(resolvedContactList, userId)
      : null;

    const createBoth = db.transaction(async (txDb) => {
      const result = await txDb.prepare(`
        INSERT INTO campaigns
          (name, subject, body_html, body_plain, contact_list,
           delay_seconds, start_time, end_time, total_contacts,
           content_variations, content_mode, send_order, user_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        name, content.subject, content.body_html, content.body_plain,
        resolvedContactList, delay_seconds, start_time, end_time,
        countRow ? countRow.total : 0,
        content_variations ? JSON.stringify(content_variations) : null,
        content_mode,
        send_order,
        userId
      );

      const campaignId = result.lastInsertRowid;
      const cleaned = cleanSteps(steps);
      if (cleaned) {
        for (const step of cleaned) {
          await txDb.prepare(`
            INSERT INTO campaign_steps (campaign_id, step_number, subject, body_html, body_plain, delay_seconds)
            VALUES (?, ?, ?, ?, ?, ?)
          `).run(campaignId, step.step_number, step.subject, step.body_html || '', step.body_plain || '', step.delay_seconds);
        }
      }

      return campaignId;
    });

    const campaignId = await createBoth();
    await recordEvent(db, userId, 'campaign.created', name);
    res.json({ success: true, id: campaignId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Update a campaign (only if draft or paused). */
router.put('/:id', async (req, res) => {
  try {
    const db = await getDb();
    const campaign = await db.prepare('SELECT status FROM campaigns WHERE id = ?').get(req.params.id);
    if (!campaign) return res.status(404).json({ error: 'Campaign not found.' });
    if (campaign.status === 'sending') {
      return res.status(400).json({ error: 'Cannot edit a campaign while it is sending. Pause it first.' });
    }
    const fields = req.body;
    const allowed = [
      'name', 'subject', 'body_html', 'body_plain', 'contact_list',
      'delay_seconds', 'start_time', 'end_time', 'content_variations', 'content_mode', 'send_order',
    ];

    const updates = [];
    const values = [];

    for (const key of allowed) {
      if (fields[key] !== undefined) {
        updates.push(`${key} = ?`);
        let val = fields[key];
        if (key === 'content_variations') {
          val = typeof fields[key] === 'string' ? fields[key] : JSON.stringify(fields[key]);
        }
        values.push(val);
      }
    }

    if (fields.contact_list) {
      const countRow = await db.prepare(
        'SELECT COUNT(*) as total FROM contacts WHERE list_name = ? AND user_id = ?'
      ).get(fields.contact_list, ownerId(req));
      updates.push('total_contacts = ?');
      values.push(countRow ? countRow.total : 0);
    }

    const fallbackContent = createDefaultCampaignContent(fields.subject, fields.body_html, fields.body_plain);
    const updateBoth = db.transaction(async (txDb) => {
      if (updates.length > 0) {
        values.push(req.params.id);
        await txDb.prepare(`UPDATE campaigns SET ${updates.join(', ')} WHERE id = ?`).run(...values);
      }

      if (!fields.subject && !fields.body_html && !fields.body_plain) {
        await txDb.prepare(`
          UPDATE campaigns
          SET subject = ?, body_html = ?, body_plain = ?
          WHERE id = ?
        `).run(fallbackContent.subject, fallbackContent.body_html, fallbackContent.body_plain, req.params.id);
      } else if (!fields.subject || !fields.body_html || !fields.body_plain) {
        const current = await txDb.prepare('SELECT subject, body_html, body_plain FROM campaigns WHERE id = ?').get(req.params.id);
        const nextSubject = fields.subject || current?.subject || fallbackContent.subject;
        const nextBodyHtml = fields.body_html || current?.body_html || fallbackContent.body_html;
        const nextBodyPlain = fields.body_plain || current?.body_plain || fallbackContent.body_plain;
        await txDb.prepare(`
          UPDATE campaigns
          SET subject = ?, body_html = ?, body_plain = ?
          WHERE id = ?
        `).run(nextSubject, nextBodyHtml, nextBodyPlain, req.params.id);
      }
      
      const cleaned = cleanSteps(fields.steps);
      if (cleaned) {
        await txDb.prepare('DELETE FROM campaign_steps WHERE campaign_id = ?').run(req.params.id);
        for (const step of cleaned) {
          await txDb.prepare(`
            INSERT INTO campaign_steps (campaign_id, step_number, subject, body_html, body_plain, delay_seconds)
            VALUES (?, ?, ?, ?, ?, ?)
          `).run(req.params.id, step.step_number, step.subject, step.body_html || '', step.body_plain || '', step.delay_seconds);
        }
      }
    });

    await updateBoth();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const db = await getDb();
    const gone = await db.prepare('SELECT name FROM campaigns WHERE id = ?').get(req.params.id);
    const deleteBoth = db.transaction(async (txDb) => {
      await txDb.prepare('DELETE FROM queue WHERE campaign_id = ?').run(req.params.id);
      await txDb.prepare('DELETE FROM campaign_recipients WHERE campaign_id = ?').run(req.params.id);
      await txDb.prepare('DELETE FROM campaign_steps WHERE campaign_id = ?').run(req.params.id);
      await txDb.prepare('DELETE FROM campaigns WHERE id = ?').run(req.params.id);
    });
    await deleteBoth();
    await recordEvent(db, ownerId(req), 'campaign.deleted', gone ? gone.name : String(req.params.id));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Create campaign from CSV data (AutoHotkey integration endpoint).
 * Accepts: campaign name, subjects, recipients (CSV rows), HTML template, optional account_id.
 * Creates campaign in draft status and queues all recipients atomically.
 */
router.post('/create-from-csv', async (req, res) => {
  const {
    name,
    subjects = [],
    recipients = [],  // array of objects: { email, ...fields }
    html_template = '',
    account_id = null,
    delay_seconds = 30,
    start_time = '08:00',
    end_time = '22:00',
    send_order = 'series',
  } = req.body;

  if (!name || recipients.length === 0) {
    return res.status(400).json({ error: 'Campaign name and recipients array are required.' });
  }

  try {
    const db = await getDb();
    const userId = ownerId(req);

    // If account_id is specified, verify it exists and is active.
    // For local/testing environments, fall back to any active account or a synthetic placeholder
    // so the campaign can still be created even before a full mail account is configured.
    let accountsForRoundRobin = [];
    if (account_id) {
      const acct = await db.prepare("SELECT id FROM accounts WHERE id = ? AND user_id = ? AND status = 'active'").get(account_id, userId);
      if (!acct) {
        const fallbackAccount = await db.prepare("SELECT id FROM accounts WHERE user_id = ? AND status = 'active' ORDER BY id LIMIT 1").get(userId);
        if (!fallbackAccount) {
          accountsForRoundRobin = [];
        } else {
          accountsForRoundRobin = [fallbackAccount];
        }
      } else {
        accountsForRoundRobin = [acct];
      }
    } else {
      // Get all active accounts for round-robin
      accountsForRoundRobin = await activeAccountsOf(db, userId);
    }

    if (accountsForRoundRobin.length === 0) {
      accountsForRoundRobin = [{ id: null }];
    }

    // Build subject string (semicolon-separated or newline-separated)
    const subjectString = Array.isArray(subjects) ? subjects.join(';') : subjects.toString();
    const contactListName = req.body.contact_list || `csv-${Date.now()}`;

    // Create campaign in draft mode, atomically with queue
    const createFromCsvTx = db.transaction(async (txDb) => {
      const result = await txDb.prepare(`
        INSERT INTO campaigns
          (name, subject, body_html, body_plain, contact_list, status, delay_seconds, start_time, end_time, total_contacts, send_order, user_id)
        VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?)
      `).run(name, subjectString, html_template, html_template, contactListName, delay_seconds, start_time, end_time, recipients.length, send_order, userId);

      const campaignId = result.lastInsertRowid;

      // Queue all recipients with round-robin account assignment
      const now = new Date();
      let currentScheduledTime = now.getTime();

      const orderedRecipients = send_order === 'random' ? shuffleArray(recipients) : recipients;

      for (let index = 0; index < orderedRecipients.length; index++) {
        const recipient = orderedRecipients[index];
        const recipEmail = recipient.email || '';
        if (!recipEmail) continue;  // Skip rows without email

        const accountId = accountsForRoundRobin[index % accountsForRoundRobin.length].id;

        // Random spacing 30-90 seconds
        const spacingSeconds = Math.floor(Math.random() * (90 - 30 + 1)) + 30;
        if (index > 0) {
          currentScheduledTime += spacingSeconds * 1000;
        }

        const scheduledAt = new Date(currentScheduledTime);

        // Serialize recipient fields as JSON
        const fieldsJson = JSON.stringify(
          Object.keys(recipient).reduce((acc, key) => {
            if (key !== 'email') acc[key] = recipient[key];
            return acc;
          }, {})
        );

        await txDb.prepare(`
          INSERT INTO queue (campaign_id, recipient_email, account_id, status, scheduled_at, fields, user_id)
          VALUES (?, ?, ?, 'pending', ?, ?, ?)
        `).run(campaignId, recipEmail, accountId, scheduledAt.toISOString(), fieldsJson, userId);
      }

      return campaignId;
    });

    const campaignId = await createFromCsvTx();

    res.json({
      success: true,
      campaign_id: campaignId,
      message: `Campaign "${name}" created with ${recipients.length} recipients queued (draft mode).`,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Launch a campaign — populate the queue with all contacts.
 * Uses round-robin account assignment.
 */
/**
 * Queue a campaign for sending. Shared by Launch and Quick Send, so both get
 * the same checks: only your mailboxes, opt-outs and invalid addresses skipped.
 * Returns { status, body } for the route to send.
 */
async function launchCampaign(db, { userId, campaignId, recipients = [] }) {
  const campaign = await db.prepare('SELECT * FROM campaigns WHERE id = ? AND user_id = ?').get(campaignId, userId);
  if (!campaign) return { status: 404, body: { error: 'Campaign not found.' } };
  if (campaign.status === 'sending') return { status: 400, body: { error: 'Campaign is already sending.' } };

  const accounts = await activeAccountsOf(db, userId);
  const ownAccountIds = new Set(accounts.map((a) => a.id));
  if (accounts.length === 0) {
    return { status: 400, body: { error: 'No active sender accounts. Add at least one mailbox first.' } };
  }

  const contacts = await db.prepare(
    'SELECT email, fields FROM contacts WHERE list_name = ? AND user_id = ? ORDER BY id ASC'
  ).all(campaign.contact_list, userId);
  const existingQueueRows = await db.prepare(
    "SELECT recipient_email, account_id, fields FROM queue WHERE campaign_id = ? AND status IN ('pending', 'sending')"
  ).all(campaignId);
  const plan = resolveLaunchRecipientPlan({ existingQueueRows, recipients, contacts });
  if (!plan.useExistingQueue && campaign.send_order === 'random') {
    plan.recipients = shuffleArray(plan.recipients);
  }

  // Protect the sender: skip opt-outs, addresses verification marked invalid,
  // malformed addresses and duplicates, and say how many were skipped.
  const skipped = await filterSendable(db, userId, plan);
  if (!plan.recipients || plan.recipients.length === 0) {
    const why = skipped.total ? ` All ${skipped.total} were skipped (${describeSkipped(skipped)}).` : '';
    return { status: 400, body: { error: `No recipients available for launch.${why || ' Add contacts first.'}`, skipped } };
  }

  const content = createDefaultCampaignContent(campaign.subject, campaign.body_html, campaign.body_plain);
  const firstStep = await db.prepare('SELECT * FROM campaign_steps WHERE campaign_id = ? AND step_number = 1').get(campaignId);

  const launchTx = db.transaction(async (txDb) => {
    await txDb.prepare('DELETE FROM queue WHERE campaign_id = ?').run(campaignId);
    await txDb.prepare('DELETE FROM campaign_recipients WHERE campaign_id = ?').run(campaignId);
    await txDb.prepare('UPDATE campaigns SET subject = ?, body_html = ?, body_plain = ? WHERE id = ?')
      .run(content.subject, content.body_html, content.body_plain, campaignId);

    let currentScheduledTime = Date.now();
    for (let index = 0; index < plan.recipients.length; index++) {
      const recipient = plan.recipients[index];
      const recipientEmail = recipient.recipient_email;
      // A mailbox named in the request is used only if it is one of yours.
      const requested = recipient.account_id != null ? Number(recipient.account_id) : null;
      const accountId = (requested != null && ownAccountIds.has(requested))
        ? requested
        : accounts[index % accounts.length]?.id ?? null;

      // Random spacing between 30 and 90 seconds; mailbox pacing applies on top.
      if (index > 0) currentScheduledTime += (Math.floor(Math.random() * 61) + 30) * 1000;
      const scheduledAt = new Date(currentScheduledTime);
      const fields = recipient.fields == null || typeof recipient.fields === 'string'
        ? recipient.fields ?? null
        : JSON.stringify(recipient.fields);

      await txDb.prepare(`
        INSERT INTO campaign_recipients (campaign_id, recipient_email, status, current_step)
        VALUES (?, ?, 'active', 1)
      `).run(campaignId, recipientEmail);
      await txDb.prepare(`
        INSERT INTO queue (campaign_id, recipient_email, account_id, status, scheduled_at, fields, step_number, campaign_step_id, user_id)
        VALUES (?, ?, ?, 'pending', ?, ?, 1, ?, ?)
      `).run(campaignId, recipientEmail, accountId, scheduledAt.toISOString(), fields, firstStep ? firstStep.id : null, userId);
    }

    await txDb.prepare(`
      UPDATE campaigns SET status = 'sending', total_contacts = ?, sent_count = 0, failed_count = 0
      WHERE id = ?
    `).run(plan.recipients.length, campaignId);
  });

  await launchTx();
  await recordEvent(db, userId, 'campaign.launched', `${campaign.name} (${plan.recipients.length} recipients)`);

  let processingStarted = true;
  let processingError = null;
  try {
    await processNextItem({ userId });
  } catch (processErr) {
    processingStarted = false;
    processingError = processErr && processErr.message ? processErr.message : String(processErr);
    logger.warn({ err: processErr, campaignId }, 'Launch queued campaign but immediate processing failed');
  }

  const skippedNote = skipped.total ? ` Skipped ${skipped.total} (${describeSkipped(skipped)}).` : '';
  return {
    status: 200,
    body: {
      success: true,
      campaign_id: Number(campaignId),
      message: `Campaign launched. ${plan.recipients.length} emails queued across ${accounts.length} account(s).${skippedNote}`,
      processing_started: processingStarted,
      processing_error: processingError,
      recipients_count: plan.recipients.length,
      accounts_count: accounts.length,
      skipped,
    },
  };
}

const EMAIL_SHAPE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/;

/** Remove recipients that must not be emailed; returns the counts by reason. */
async function filterSendable(db, userId, plan) {
  const skipped = { unsubscribed: 0, invalid: 0, malformed: 0, duplicate: 0, total: 0 };
  const optedOut = new Set((await db.prepare('SELECT email FROM suppressions WHERE user_id = ?').all(userId)).map((r) => r.email));
  const invalid = new Set((await db.prepare("SELECT LOWER(email) AS email FROM contacts WHERE user_id = ? AND verify_status = 'invalid'").all(userId)).map((r) => r.email));
  const seen = new Set();
  plan.recipients = (plan.recipients || []).filter((r) => {
    const email = String(r.recipient_email || '').trim().toLowerCase();
    let reason = null;
    if (!EMAIL_SHAPE.test(email)) reason = 'malformed';
    else if (seen.has(email)) reason = 'duplicate';
    else if (optedOut.has(email)) reason = 'unsubscribed';
    else if (invalid.has(email)) reason = 'invalid';
    if (reason) {
      skipped[reason]++;
      skipped.total++;
      return false;
    }
    seen.add(email);
    r.recipient_email = String(r.recipient_email).trim();
    return true;
  });
  return skipped;
}

function describeSkipped(s) {
  const parts = [];
  if (s.unsubscribed) parts.push(`${s.unsubscribed} unsubscribed`);
  if (s.invalid) parts.push(`${s.invalid} invalid`);
  if (s.malformed) parts.push(`${s.malformed} not an email address`);
  if (s.duplicate) parts.push(`${s.duplicate} duplicate`);
  return parts.join(', ');
}

router.post('/:id/launch', async (req, res) => {
  try {
    const db = await getDb();
    const { status, body } = await launchCampaign(db, {
      userId: ownerId(req),
      campaignId: req.params.id,
      recipients: req.body.recipients || req.body.contacts || [],
    });
    res.status(status).json(body);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Quick Send: a one-off email to a pasted list, sent through the normal
 * campaign path (your mailboxes, time window, pacing, opt-outs, follow-ups
 * stop on reply). Named after its subject so it is easy to find later.
 * Body: { subject, body_html, recipients: [{ email, ...fields }], start_time?, end_time?, account_id? }
 */
router.post('/quick-send', async (req, res) => {
  const { subject, body_html, recipients, start_time = '00:00', end_time = '23:59', account_id = null } = req.body || {};
  if (!subject || !String(subject).trim()) return res.status(400).json({ error: 'Add a subject.' });
  if (!body_html || !String(body_html).trim()) return res.status(400).json({ error: 'Write the email first.' });
  if (!Array.isArray(recipients) || recipients.length === 0) return res.status(400).json({ error: 'Add at least one recipient.' });
  if (recipients.length > 5000) return res.status(400).json({ error: 'Quick Send takes up to 5,000 recipients. Use a campaign for more.' });

  try {
    const db = await getDb();
    const userId = ownerId(req);
    const name = `Quick send: ${String(subject).trim().slice(0, 80)}`;
    const created = await db.prepare(`
      INSERT INTO campaigns (name, subject, body_html, body_plain, contact_list, status, start_time, end_time, user_id)
      VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?)
    `).run(name, String(subject).trim(), body_html, body_html, `quick-send-${Date.now()}`, start_time, end_time, userId);
    const campaignId = created.lastInsertRowid;

    const list = recipients.map((r) => {
      const { email, ...fields } = r || {};
      return { email, account_id, fields: Object.keys(fields).length ? JSON.stringify(fields) : null };
    });
    const { status, body } = await launchCampaign(db, { userId, campaignId, recipients: list });
    if (status !== 200) {
      // Nothing was queued: don't leave an empty draft behind.
      await db.prepare("DELETE FROM campaigns WHERE id = ? AND user_id = ? AND status = 'draft'").run(campaignId, userId);
    }
    res.status(status).json(body);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Pause a running campaign. */
router.post('/:id/pause', async (req, res) => {
  try {
    const db = await getDb();
    await db.prepare("UPDATE campaigns SET status = 'paused' WHERE id = ?").run(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Resume a paused campaign. What came due while it was paused is due from now, not overdue. */
router.post('/:id/resume', async (req, res) => {
  try {
    const db = await getDb();
    const now = new Date().toISOString();
    await db.prepare("UPDATE queue SET scheduled_at = ? WHERE campaign_id = ? AND status = 'pending' AND scheduled_at < ?").run(now, req.params.id, now);
    await db.prepare("UPDATE campaigns SET status = 'sending' WHERE id = ?").run(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Send what this campaign has due right now, and say how it went. */
router.post('/:id/retry-processing', async (req, res) => {
  try {
    const db = await getDb();
    const campaign = await db.prepare('SELECT id FROM campaigns WHERE id = ?').get(req.params.id);
    if (!campaign) return res.status(404).json({ error: 'Campaign not found.' });

    const pendingRow = await db.prepare("SELECT COUNT(*) as total FROM queue WHERE campaign_id = ? AND status IN ('pending','sending')").get(req.params.id);
    if (!pendingRow || pendingRow.total === 0) {
      return res.status(400).json({ error: 'No pending queue items for this campaign to process.' });
    }

    let processingStarted = true;
    let processingError = null;
    let result = { sent: 0, failed: 0, error: null };
    try {
      result = await processNextItem({ userId: ownerId(req), campaignId: campaign.id });
    } catch (err) {
      processingStarted = false;
      processingError = err && err.message ? err.message : String(err);
      logger.warn({ err, campaignId: req.params.id }, 'Retry processing failed');
    }

    res.json({
      success: true,
      processing_started: processingStarted,
      processing_error: processingError,
      sent: result.sent,
      failed: result.failed,
      send_error: result.error ? explainSmtpError(result.error) : null,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Retry processing repeatedly until pending queue for this campaign is drained or safety limit reached. */
router.post('/:id/retry-all', async (req, res) => {
  const maxIterations = parseInt(req.body.max_iterations, 10) || 50;
  const maxSeconds = parseInt(req.body.max_seconds, 10) || 30;

  try {
    const db = await getDb();
    const campaign = await db.prepare('SELECT id, status FROM campaigns WHERE id = ?').get(req.params.id);
    if (!campaign) return res.status(404).json({ error: 'Campaign not found.' });

    // Requeue any permanently failed items to pending for a fresh attempt
    const nowIso = new Date().toISOString();
    await db.prepare("UPDATE queue SET status = 'pending', retry_count = 0, scheduled_at = ? WHERE campaign_id = ? AND status = 'failed'").run(nowIso, req.params.id);

    // If campaign is not sending, set it to sending so the scheduler can process it
    if (campaign.status !== 'sending') {
      await db.prepare("UPDATE campaigns SET status = 'sending' WHERE id = ?").run(req.params.id);
    }

    let iterations = 0;
    const start = Date.now();
    let processedCount = 0;
    let lastError = null;

    while (iterations < maxIterations && ((Date.now() - start) / 1000) < maxSeconds) {
      const pendingRow = await db.prepare("SELECT COUNT(*) as total FROM queue WHERE campaign_id = ? AND status = 'pending' AND scheduled_at <= ?").get(req.params.id, new Date().toISOString());
      if (!pendingRow || pendingRow.total === 0) break;

      const before = pendingRow.total;
      let round;
      try {
        round = await processNextItem({ userId: ownerId(req) });
      } catch (err) {
        lastError = err && err.message ? err.message : String(err);
        logger.warn({ err, campaignId: req.params.id }, 'retry-all: processNextItem failed');
        break;
      }

      const afterRow = await db.prepare("SELECT COUNT(*) as total FROM queue WHERE campaign_id = ? AND status = 'pending' AND scheduled_at <= ?").get(req.params.id, new Date().toISOString());
      const after = afterRow ? afterRow.total : 0;
      processedCount += Math.max(0, before - after);
      iterations++;
      // The rest is waiting for its mailbox or its sending hours.
      if (round.sent + round.failed === 0) break;
    }

    const remainingRow = await db.prepare("SELECT COUNT(*) as total FROM queue WHERE campaign_id = ? AND status IN ('pending','sending')").get(req.params.id);
    const remaining = remainingRow ? remainingRow.total : 0;

    res.json({ success: true, processed_count: processedCount, remaining_pending: remaining, iterations, processing_error: lastError });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Preview campaign email templates with resolved spintax and dynamic fields */
router.get('/:id/preview', async (req, res) => {
  try {
    const db = await getDb();
    const campaign = await db.prepare('SELECT * FROM campaigns WHERE id = ?').get(req.params.id);
    if (!campaign) return res.status(404).json({ error: 'Campaign not found.' });

    // Retrieve active accounts for display name / sender email preview
    const accounts = await db.prepare("SELECT email, display_name FROM accounts WHERE user_id = ? AND status = 'active'").all(ownerId(req));
    const defaultAccount = accounts.length > 0 ? accounts[0] : { email: 'no-sender@peakxender.com', display_name: 'System Default' };

    // Get up to 3 sample contacts to show different personalization outputs
    const count = parseInt(req.query.count, 10) || 3;
    const contacts = await db.prepare(
      'SELECT * FROM contacts WHERE list_name = ? AND user_id = ? LIMIT ?'
    ).all(campaign.contact_list, ownerId(req), Math.min(count, 10));

    // Support previewing a specific step
    const stepNum = parseInt(req.query.step, 10) || 1;
    const step = await db.prepare('SELECT * FROM campaign_steps WHERE campaign_id = ? AND step_number = ?').get(req.params.id, stepNum);
    const subject = step ? step.subject : campaign.subject;
    const body_html = step ? step.body_html : campaign.body_html;

    const mockContacts = contacts.length > 0 ? contacts : [
      { email: 'john@example.com', fields: JSON.stringify({ first_name: 'John', store_name: 'John\'s Shop' }) },
      { email: 'jane@example.com', fields: JSON.stringify({ first_name: 'Jane', store_name: 'Jane\'s Boutique' }) }
    ];
    
    const previews = mockContacts.map((c, index) => {
      const acc = accounts[index % accounts.length] || defaultAccount;
      return {
        recipient_email: c.email,
        sender_email: acc.email,
        subject: personalise(subject, c.email, c.fields, acc.display_name),
        body_html: personalise(body_html, c.email, c.fields, acc.display_name)
      };
    });

    res.json(previews);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Get recipients tracking status for a campaign */
router.get('/:id/recipients', async (req, res) => {
  try {
    const db = await getDb();
    const recipients = await db.prepare(`
      SELECT recipient_email, status, current_step, last_sent_at, created_at
      FROM campaign_recipients
      WHERE campaign_id = ?
      ORDER BY created_at DESC
    `).all(req.params.id);
    res.json(recipients);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Update status of a campaign recipient (e.g. mark as Replied or Unsubscribed) */
router.post('/:id/recipients/status', async (req, res) => {
  const { email, status } = req.body;
  if (!email || !status) {
    return res.status(400).json({ error: 'recipient email and status are required.' });
  }

  try {
    const db = await getDb();
    const tx = db.transaction(async (txDb) => {
      await txDb.prepare(`
        UPDATE campaign_recipients
        SET status = ?
        WHERE campaign_id = ? AND recipient_email = ?
      `).run(status, req.params.id, email);

      if (status === 'replied' || status === 'unsubscribed') {
        // Cancel all pending/sending queue items for this recipient in this campaign
        await txDb.prepare(`
          DELETE FROM queue
          WHERE campaign_id = ? AND recipient_email = ? AND status IN ('pending', 'sending')
        `).run(req.params.id, email);
      }
    });

    await tx();

    // Finalize campaign if no active queue items remain after recipient status change.
    await completeCampaignIfNoActiveQueue(db, req.params.id);

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
