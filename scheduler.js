/**
 * scheduler.js — Background email worker.
 *
 * Runs every 30 seconds via node-cron.
 * Picks the next pending queue item, checks the sending window,
 * sends the email via Gmail API, and updates the queue/campaign status.
 *
 * Round-robin account rotation is pre-assigned at campaign launch time,
 * so this worker just processes each item with its assigned account.
 */

const cron = require('node-cron');
const { unsubscribeHeaders } = require('./lib/unsubscribe');
const crypto = require('crypto');
const { followUpSubject, threadHeaders } = require('./lib/followUps');
const { pacingFor, nextSendAt, isWaiting, parseTime } = require('./lib/sendPacing');
const { google } = require('googleapis');
const { getDb } = require('./db');
const logger = require('./logger');

// Import helpers from the accounts route
const {
  ensureFreshToken,
  makeRawEmail,
  getOAuth2Client,
  createSmtpTransport,
} = require('./routes/accounts');
const { parseSpintax } = require('./execution/spintax');

// ---------------------------------------------------------------------------
// Sending-window check
// ---------------------------------------------------------------------------

/**
 * Check if a time (now by default) is within the campaign's allowed sending window.
 */
function isWithinSendingWindow(campaign, now = new Date()) {
  if (campaign.ignore_window || campaign.start_time === '00:00' && (campaign.end_time === '23:59' || campaign.end_time === '24:00')) {
    return true;
  }
  const hours = now.getHours();
  const minutes = now.getMinutes();
  const currentTime = hours * 60 + minutes;

  const [startH = 8, startM = 0] = (campaign.start_time || '08:00').split(':').map(Number);
  const [endH = 22, endM = 0] = (campaign.end_time || '22:00').split(':').map(Number);

  const startMinutes = startH * 60 + startM;
  const endMinutes = endH * 60 + endM;

  if (startMinutes === endMinutes) return true;

  if (startMinutes <= endMinutes) {
    return currentTime >= startMinutes && currentTime <= endMinutes;
  } else {
    // Overnight window (e.g. 22:00 to 06:00)
    return currentTime >= startMinutes || currentTime <= endMinutes;
  }
}

// ---------------------------------------------------------------------------
// Content variation (spintax-like rotation)
// ---------------------------------------------------------------------------

/**
 * If campaign has content_variations, pick one based on the queue item index.
 * Returns { subject, body_html }.
 */
function getContent(campaign, queueItem) {
  const subject = campaign.c_subject || campaign.subject;
  const body_html = campaign.c_body_html || campaign.body_html;
  if (campaign.content_mode !== 'rotation' || !campaign.content_variations) {
    return {
      subject: subject,
      body_html: body_html,
    };
  }

  try {
    const variations = JSON.parse(campaign.content_variations);
    if (!Array.isArray(variations) || variations.length === 0) {
      return { subject: subject, body_html: body_html };
    }
    const index = (queueItem.id - 1) % variations.length;
    const v = variations[index];
    return {
      subject: v.subject || subject,
      body_html: v.body_html || body_html,
    };
  } catch {
    return { subject: subject, body_html: body_html };
  }
}

/**
 * Simple template variable replacement.
 * Supports {{email}} and {{date}}.
 */
function personalise(text, recipient, fieldsStr, accountDisplayName) {
  if (!text) return text;

  // 1. Run Spintax resolution
  let result = parseSpintax(text);

  // 2. Parse fields JSON
  let fields = {};
  if (fieldsStr) {
    try {
      fields = typeof fieldsStr === 'string' ? JSON.parse(fieldsStr) : fieldsStr;
    } catch (_) {
      fields = {};
    }
  }

  // Get local part and domain part of email
  const [localPart, domainPart] = recipient ? recipient.split('@') : ['', ''];
  const pSname = domainPart ? domainPart.split('.')[0] : '';
  const displayName = fields.first_name || fields.name || fields.firstName || localPart || '';
  const storeName = fields.store_name || fields.store || fields.storeName || domainPart || '';
  const brandName = accountDisplayName || fields.brand || '';

  const now = new Date().toLocaleDateString('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  });

  const resolveVar = (key) => {
    const normKey = key.trim().toLowerCase();

    // Check built-in or fallbacks
    if (normKey === 'email') return recipient || '';
    if (normKey === 'date') return now;
    if (normKey === 'name' || normKey === 'first_name' || normKey === 'firstname') return displayName;
    if (normKey === 'store' || normKey === 'store_name' || normKey === 'storename') return storeName;
    if (normKey === 'sname') return pSname;
    if (normKey === 'brand') return brandName;

    // Direct lookups in custom fields
    if (fields && fields[normKey] !== undefined && fields[normKey] !== null) return String(fields[normKey]);
    if (fields && fields[key] !== undefined && fields[key] !== null) return String(fields[key]);

    // Case-insensitive fallback lookup
    if (fields && typeof fields === 'object') {
      const matchKey = Object.keys(fields).find(k => k.toLowerCase() === normKey);
      if (matchKey && fields[matchKey] !== undefined && fields[matchKey] !== null) {
        return String(fields[matchKey]);
      }
    }

    // Return empty string to cleanly omit missing placeholder
    return '';
  };

  // 3. Dynamic double curly brace {{variable}} replacements
  result = result.replace(/\{\{([^{}]+)\}\}/g, (_, key) => resolveVar(key));

  // 4. Dynamic single curly brace {variable} replacements (excluding spintax containing pipe '|')
  result = result.replace(/\{([a-zA-Z0-9_\-\s]+)\}/g, (_, key) => resolveVar(key));

  return result;
}

/**
 * Parses the HTML email body, wraps outbound links in redirect tracking URLs,
 * and appends a hidden 1x1 image tracking pixel.
 */
function injectTracking(bodyHtml, queueItemId) {
  if (!bodyHtml) return bodyHtml;
  const baseUrl = process.env.TRACKING_BASE_URL || 'http://localhost:3000';

  // Match href="url" or href='url'
  let trackedBody = bodyHtml.replace(/href=(["'])([^"'\s>]+)\1/gi, (match, quote, url) => {
    // Skip anchor tags, email links, phone links, and existing track routes
    if (url.startsWith('#') || url.startsWith('mailto:') || url.startsWith('tel:') || url.includes('/api/track/')) {
      return match;
    }
    const wrappedUrl = `${baseUrl}/api/track/click/${queueItemId}?url=${encodeURIComponent(url)}`;
    return `href=${quote}${wrappedUrl}${quote}`;
  });

  // Inject open tracking pixel
  const pixelUrl = `${baseUrl}/api/track/open/${queueItemId}`;
  const pixelTag = `<img src="${pixelUrl}" width="1" height="1" alt="" style="display:none;" />`;

  if (trackedBody.includes('</body>')) {
    trackedBody = trackedBody.replace('</body>', `${pixelTag}</body>`);
  } else {
    trackedBody += pixelTag;
  }

  return trackedBody;
}

// ---------------------------------------------------------------------------
// Send one email
// ---------------------------------------------------------------------------

/**
 * Send one campaign email. thread = { inReplyTo, threadId } makes it a
 * follow-up in the same conversation. Returns { messageId, threadId }.
 */
async function sendEmail(account, to, subject, bodyHtml, queueItemId, thread = {}) {
  const domain = String(account.email || '').split('@')[1] || 'localhost';
  const messageId = `<${crypto.randomUUID()}@${domain}>`;
  const fromAddr = account.display_name
    ? `"${String(account.display_name).replace(/["\r\n]/g, '')}" <${account.email}>`
    : account.email;

  // RFC 8058 List-Unsubscribe headers (required by Gmail for bulk senders).
  // Requests reach the sender's own mailbox, or the app's one-click link.
  const unsubHeaders = unsubscribeHeaders(account.email, queueItemId, process.env.TRACKING_BASE_URL);
  const extraHeaders = { ...unsubHeaders, ...threadHeaders(thread.inReplyTo) };

  if (account.type === 'smtp') {
    // Send via Nodemailer SMTP transport
    const transport = createSmtpTransport(account);
    await transport.sendMail({
      from: fromAddr,
      to,
      subject,
      html: bodyHtml,
      messageId,
      headers: extraHeaders,
    });
  } else {
    // Send via Gmail API (OAuth)
    const accessToken = await ensureFreshToken(account);
    const oauth2 = getOAuth2Client();
    oauth2.setCredentials({ access_token: accessToken });

    const gmail = google.gmail({ version: 'v1', auth: oauth2 });
    const raw = makeRawEmail(fromAddr, to, subject, bodyHtml, { 'Message-ID': messageId, ...extraHeaders });

    const sent = await gmail.users.messages.send({
      userId: 'me',
      requestBody: thread.threadId ? { raw, threadId: thread.threadId } : { raw },
    });
    return { messageId, threadId: (sent && sent.data && sent.data.threadId) || thread.threadId || null };
  }
  return { messageId, threadId: null };
}

// ---------------------------------------------------------------------------
// Process one queue item
// ---------------------------------------------------------------------------

/**
 * Send what is due. { userId } limits the run to one account's emails (used
 * by Launch and Retry clicks, so one customer's click never sends another's),
 * { campaignId } to one campaign. Returns how it went: { sent, failed, error },
 * where error is the newest reason an email could not go out.
 */
async function processNextItem({ userId = null, campaignId = null } = {}) {
  const result = { sent: 0, failed: 0, error: null };
  let db;
  try {
    db = await getDb();
  } catch (err) {
    logger.error({ err }, 'DB not ready');
    return result;
  }

  const BATCH_SIZE = parseInt(process.env.SCHEDULER_BATCH_SIZE, 10) || 10;
  const nowIso = new Date().toISOString();

  // Find the next pending items whose scheduled time has passed
  // Only emails of active (not suspended) accounts, sent from a mailbox the
  // same account owns.
  const items = await db.prepare(`
    SELECT q.*, c.status as campaign_status, c.user_id as campaign_user_id,
           c.subject as c_subject, c.body_html as c_body_html,
           c.start_time, c.end_time,
           c.content_variations, c.content_mode
    FROM queue q
    JOIN campaigns c ON q.campaign_id = c.id
    JOIN users u ON u.id = c.user_id
    LEFT JOIN accounts a ON q.account_id = a.id
    WHERE q.status = 'pending'
      AND c.status = 'sending'
      AND COALESCE(u.status, 'active') = 'active'
      AND q.scheduled_at <= ?
      AND (a.next_send_at IS NULL OR a.next_send_at <= ?)
      ${userId ? 'AND c.user_id = ?' : ''}
      ${campaignId ? 'AND c.id = ?' : ''}
    ORDER BY q.scheduled_at ASC
    LIMIT ?
  `).all(nowIso, nowIso, ...(userId ? [userId] : []), ...(campaignId ? [campaignId] : []), BATCH_SIZE);
  // Older rows may lack the owner on the queue row; the campaign has it.
  for (const it of items) it.user_id = it.user_id || it.campaign_user_id;

  if (!items || items.length === 0) {
    await completeEmptySendingCampaigns(db);
    return result;
  }

  const accountSentInBatch = {};
  const sentByUserInBatch = {};
  const capCache = new Map();

  // Process items grouped by account to avoid race conditions on account counters.
  const concurrency = parseInt(process.env.SENDER_CONCURRENCY || '3', 10) || 3;
  const groups = new Map();
  for (const item of items) {
    const key = String(item.account_id || 'null');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }

  const groupEntries = Array.from(groups.entries());
  let idx = 0;

  async function processGroup(_accountIdKey, groupItems) {
    for (const item of groupItems) {
      // Check sending window
      if (!isWithinSendingWindow(item)) {
        continue; // Outside allowed hours, skip this one
      }

      // Get the assigned sender account
      const account = await db.prepare('SELECT * FROM accounts WHERE id = ?').get(item.account_id);
      if (!account || account.status !== 'active' || account.user_id !== item.user_id) {
        // Mark as failed — no valid account
        await db.prepare("UPDATE queue SET status = 'failed', error = 'Account inactive or missing' WHERE id = ?").run(item.id);
        await db.prepare('UPDATE campaigns SET failed_count = failed_count + 1 WHERE id = ?').run(item.campaign_id);
        await logEvent(db, item.campaign_id, item.account_id, item.recipient_email, 'failed', 'Account inactive or missing', item.id, item.user_id);
        result.failed += 1;
        result.error = 'The mailbox was paused or removed.';
        continue;
      }

      // This mailbox is still waiting out its random gap since its last send:
      // leave the email queued; it goes out on a later run.
      if (isWaiting(account)) {
        continue;
      }

      // Today's limit: the full daily limit, or less while a new mailbox ramps up
      const dailyLimit = pacingFor(account).todayLimit;
      const currentSent = account.daily_sent + (accountSentInBatch[account.id] || 0);
      if (currentSent >= dailyLimit) {
        logger.info({ email: account.email, dailyLimit, itemId: item.id }, 'Account daily limit hit. Rescheduling queue item to tomorrow');
        // Reschedule to tomorrow (add 1 day)
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        await db.prepare("UPDATE queue SET scheduled_at = ? WHERE id = ?").run(tomorrow.toISOString(), item.id);
        continue;
      }

      // The account's own cap across all its mailboxes (plan limit).
      const cap = await accountDailyCap(db, item.user_id, capCache);
      if (cap.sent + (sentByUserInBatch[item.user_id] || 0) >= cap.limit) {
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        await db.prepare("UPDATE queue SET scheduled_at = ? WHERE id = ?").run(tomorrow.toISOString(), item.id);
        logger.info({ userId: item.user_id, limit: cap.limit }, 'Account reached its daily sending limit; rescheduled to tomorrow');
        continue;
      }

      // Check if recipient has replied or unsubscribed in this campaign
      const recipientTracker = await db.prepare('SELECT status FROM campaign_recipients WHERE campaign_id = ? AND recipient_email = ?').get(item.campaign_id, item.recipient_email);
      // Opt-outs are per account: someone who unsubscribed from this customer.
      const optedOut = await db.prepare('SELECT email FROM suppressions WHERE user_id = ? AND email = ?').get(item.user_id, String(item.recipient_email || '').toLowerCase());
      if (optedOut || (recipientTracker && (recipientTracker.status === 'replied' || recipientTracker.status === 'unsubscribed'))) {
        // Delete from queue directly and skip
        await db.prepare("DELETE FROM queue WHERE id = ?").run(item.id);
        logger.info({ recipient: item.recipient_email, campaignId: item.campaign_id }, 'Skipping email send: recipient replied or unsubscribed');
        await completeCampaignIfNoActiveQueue(db, item.campaign_id);
        continue;
      }

      // Reserve a send slot atomically and mark as sending in the same DB transaction.
      // This prevents race conditions under high concurrency.
      let reserved = false;
      try {
        reserved = await db.transaction(async (tx) => {
          const accRow = await tx.prepare('SELECT * FROM accounts WHERE id = ?').get(account.id);
          if (!accRow) return false;
          const limit = pacingFor(accRow).todayLimit;
          if ((accRow.daily_sent || 0) >= limit) {
            return false;
          }
          // Claim the email only if it is still pending: when two workers run at
          // once (the scheduled worker and a Launch click), only one sends it.
          const claim = await tx.prepare("UPDATE queue SET status = 'sending', claimed_at = ? WHERE id = ? AND status = 'pending'").run(new Date().toISOString(), item.id);
          if (!claim || claim.changes === 0) return 'taken';
          // Increment the counter and mark queue item as sending atomically
          // Count the send and start this mailbox's next random gap
          await tx.prepare('UPDATE accounts SET daily_sent = daily_sent + 1, next_send_at = ? WHERE id = ?')
            .run(nextSendAt(accRow), account.id);
          return true;
        })();
      } catch (txErr) {
        logger.error({ err: txErr, account: account.id, item: item.id }, 'Error reserving send slot');
        reserved = false;
      }

      if (reserved === 'taken') {
        // Another worker already has this email; leave it to them.
        continue;
      }

      if (!reserved) {
        // Could not reserve a slot — reschedule or mark appropriately
        logger.info({ accountId: account.id, itemId: item.id }, 'Account daily limit reached or reservation failed; rescheduling item');
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        await db.prepare("UPDATE queue SET scheduled_at = ? WHERE id = ?").run(tomorrow.toISOString(), item.id);
        continue;
      }
      // Track in-memory as well for the current batch
      accountSentInBatch[account.id] = (accountSentInBatch[account.id] || 0) + 1;
      sentByUserInBatch[item.user_id] = (sentByUserInBatch[item.user_id] || 0) + 1;

      try {
        // Get content: load from step table if campaign_step_id is present, otherwise fallback to main campaign fields
        let subject, body_html;
        if (item.campaign_step_id) {
          const step = await db.prepare('SELECT subject, body_html FROM campaign_steps WHERE id = ?').get(item.campaign_step_id);
          if (step) {
            subject = step.subject;
            body_html = step.body_html;
          }
        }

        // A follow-up step may leave its subject empty on purpose (it then
        // replies as "Re: ..."), so only its body falls back to the campaign.
        const isFollowUpStep = Boolean(item.campaign_step_id) && (item.step_number || 1) > 1;
        if (!body_html || (!subject && !isFollowUpStep)) {
          const contentRes = getContent(item, item);
          if (!subject && !isFollowUpStep) subject = contentRes.subject;
          if (!body_html) body_html = contentRes.body_html;
        }

        // A follow-up with no subject of its own continues the thread as "Re: <previous subject>".
        let previousSubject = '';
        if (item.in_reply_to) {
          const prev = await db.prepare('SELECT final_subject FROM queue WHERE sent_message_id = ?').get(item.in_reply_to);
          previousSubject = (prev && prev.final_subject) || '';
        }
        const finalSubject = followUpSubject(
          personalise(subject, item.recipient_email, item.fields, account.display_name),
          previousSubject,
          (item.step_number || 1) > 1
        ) || personalise(getContent(item, item).subject, item.recipient_email, item.fields, account.display_name);
        const personalisedBody = personalise(body_html, item.recipient_email, item.fields, account.display_name);
        const finalBody = injectTracking(personalisedBody, item.id);

        const sentInfo = await sendEmail(account, item.recipient_email, finalSubject, finalBody, item.id, {
          inReplyTo: item.in_reply_to,
          threadId: item.thread_id,
        });
        await db.prepare('UPDATE queue SET sent_message_id = ?, thread_id = ? WHERE id = ?')
          .run(sentInfo.messageId, sentInfo.threadId, item.id);

        // Mark as sent
        await db.prepare("UPDATE queue SET status = 'sent', sent_at = ?, final_subject = ?, final_body = ? WHERE id = ?")
          .run(new Date().toISOString(), finalSubject, finalBody, item.id);
        await db.prepare('UPDATE campaigns SET sent_count = sent_count + 1 WHERE id = ?').run(item.campaign_id);

        await logEvent(db, item.campaign_id, account.id, item.recipient_email, 'sent', 'OK', item.id, item.user_id);
        logger.info({ recipient: item.recipient_email, sender: account.email }, 'Email sent successfully');
        result.sent += 1;

        // Update recipient step status & queue follow-ups
        const currentStepNum = item.step_number || 1;
        await db.prepare(`
          UPDATE campaign_recipients
          SET current_step = ?, last_sent_at = ?
          WHERE campaign_id = ? AND recipient_email = ?
        `).run(currentStepNum, new Date().toISOString(), item.campaign_id, item.recipient_email);

        // Check if there is a next step in the campaign
        const nextStep = await db.prepare('SELECT * FROM campaign_steps WHERE campaign_id = ? AND step_number = ?').get(item.campaign_id, currentStepNum + 1);

        if (nextStep) {
          // Schedule next step if recipient status is active
          const rec = await db.prepare('SELECT status FROM campaign_recipients WHERE campaign_id = ? AND recipient_email = ?').get(item.campaign_id, item.recipient_email);
          if (rec && rec.status === 'active') {
            const delayMs = (nextStep.delay_seconds || 86400) * 1000;
            const scheduledTime = new Date(Date.now() + delayMs);

            await db.prepare(`
              INSERT INTO queue (campaign_id, recipient_email, account_id, status, scheduled_at, fields, step_number, campaign_step_id, in_reply_to, thread_id, user_id)
              VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?)
            `).run(item.campaign_id, item.recipient_email, account.id, scheduledTime.toISOString(), item.fields, nextStep.step_number, nextStep.id, sentInfo.messageId, sentInfo.threadId, item.user_id);

            logger.info({ recipient: item.recipient_email, campaignId: item.campaign_id, nextStep: nextStep.step_number, scheduledAt: scheduledTime }, 'Scheduled follow-up email step');
          }
        } else {
          // Mark recipient campaign run as completed
          await db.prepare(`
            UPDATE campaign_recipients
            SET status = 'completed'
            WHERE campaign_id = ? AND recipient_email = ? AND status = 'active'
          `).run(item.campaign_id, item.recipient_email);
        }

        await completeCampaignIfNoActiveQueue(db, item.campaign_id);
      } catch (err) {
        result.failed += 1;
        result.error = err.message;
        // Decrement the batch count for this account since it failed to send
        if (accountSentInBatch[account.id] > 0) {
          accountSentInBatch[account.id]--;
        }
        if (sentByUserInBatch[item.user_id] > 0) sentByUserInBatch[item.user_id]--;

        // If we reserved a DB slot earlier, release it so other items can use it
        if (reserved) {
          try {
            await db.prepare('UPDATE accounts SET daily_sent = daily_sent - 1 WHERE id = ? AND daily_sent > 0').run(account.id);
          } catch (decErr) {
            logger.error({ err: decErr, account: account.id }, 'Failed to decrement daily_sent after send failure');
          }
        }

        // Check retry_count for exponential backoff
        const currentRetryCount = item.retry_count || 0;
        if (currentRetryCount < 3) {
          const nextRetryCount = currentRetryCount + 1;
          // Exponential backoff minutes: 1st retry: 5 mins, 2nd: 15 mins, 3rd: 45 mins
          const backoffMinutes = Math.pow(3, nextRetryCount - 1) * 5;
          const nextAttempt = new Date(Date.now() + backoffMinutes * 60 * 1000);

          await db.prepare("UPDATE queue SET status = 'pending', retry_count = ?, scheduled_at = ?, error = ? WHERE id = ?")
            .run(nextRetryCount, nextAttempt.toISOString(), err.message, item.id);

          await logEvent(db, item.campaign_id, account.id, item.recipient_email, 'retry', `Attempt ${nextRetryCount} failed: ${err.message}. Retrying at ${nextAttempt.toISOString()}`, item.id, item.user_id);
          logger.warn({ err, recipient: item.recipient_email, attempt: nextRetryCount, backoffMinutes }, 'Temporary sending failure');
        } else {
          // Mark as failed permanently
            await db.prepare("UPDATE queue SET status = 'failed', error = ? WHERE id = ?").run(err.message, item.id);
          await db.prepare('UPDATE campaigns SET failed_count = failed_count + 1 WHERE id = ?').run(item.campaign_id);
          await logEvent(db, item.campaign_id, account.id, item.recipient_email, 'failed', err.message, item.id, item.user_id);
          await pauseOnFailureSpike(db, item.user_id);
            logger.error({ err, recipient: item.recipient_email }, 'Permanent sending failure');

          // Reservation was consumed for this permanent failure — decrement to free quota
          if (reserved) {
            try {
              await db.prepare('UPDATE accounts SET daily_sent = daily_sent - 1 WHERE id = ? AND daily_sent > 0').run(account.id);
            } catch (decErr) {
              logger.error({ err: decErr, account: account.id }, 'Failed to decrement daily_sent after permanent failure');
            }
          }

          await completeCampaignIfNoActiveQueue(db, item.campaign_id);
        }
      }
    }
  }

  // Run groups with limited concurrency
  const workers = new Array(concurrency).fill(null).map(async () => {
    while (true) {
      const i = idx++;
      if (i >= groupEntries.length) break;
      const [accountKey, groupItems] = groupEntries[i];
      try {
        await processGroup(accountKey, groupItems);
      } catch (err) {
        logger.error({ err, accountKey }, 'Error processing account group');
      }
    }
  });

  await Promise.all(workers);
  return result;
}

async function completeCampaignIfNoActiveQueue(db, campaignId) {
  try {
    const row = await db.prepare(`
      SELECT COUNT(*) as activeCount
      FROM queue
      WHERE campaign_id = ? AND status IN ('pending', 'sending')
    `).get(campaignId);

    if (!row || row.activeCount === 0) {
      await db.prepare("UPDATE campaigns SET status = 'completed' WHERE id = ? AND status = 'sending'").run(campaignId);
      logger.info({ campaignId }, 'Campaign marked completed (no active queue items remain)');
    }
  } catch (err) {
    logger.error({ err, campaignId }, 'Error finalizing campaign completion');
  }
}

async function completeEmptySendingCampaigns(db) {
  try {
    const rows = await db.prepare(`
      SELECT c.id
      FROM campaigns c
      LEFT JOIN (
        SELECT campaign_id, COUNT(*) as activeCount
        FROM queue
        WHERE status IN ('pending', 'sending')
        GROUP BY campaign_id
      ) q ON q.campaign_id = c.id
      WHERE c.status = 'sending' AND COALESCE(q.activeCount, 0) = 0
    `).all();

    for (const row of rows) {
      await db.prepare("UPDATE campaigns SET status = 'completed' WHERE id = ?").run(row.id);
      logger.info({ campaignId: row.id }, 'Campaign marked completed during scheduler sweep (no active queue items)');
    }
  } catch (err) {
    logger.error({ err }, 'Error completing empty sending campaigns');
  }
}

// ---------------------------------------------------------------------------
// Log helper
// ---------------------------------------------------------------------------

async function logEvent(db, campaignId, accountId, recipient, status, message, queueId = null, userId = null) {
  try {
    await db.prepare(`
      INSERT INTO logs (campaign_id, account_id, recipient_email, status, message, queue_id, user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(campaignId, accountId, recipient, status, message, queueId, userId);
  } catch (err) {
    // Fallback if queue_id column doesn't exist yet in the database
    try {
      await db.prepare(`
        INSERT INTO logs (campaign_id, account_id, recipient_email, status, message)
        VALUES (?, ?, ?, ?, ?)
      `).run(campaignId, accountId, recipient, status, message);
    } catch (fallbackErr) {
      logger.error({ err: fallbackErr }, 'Log write error');
    }
  }
}

// ---------------------------------------------------------------------------
// Startup: crash recovery + validation
// ---------------------------------------------------------------------------

(async () => {
  try {
    const db = await getDb();

    await recoverStuckSends(db);
  } catch (err) {
    logger.error({ err }, 'Startup recovery failed');
  }

  // Warn if TRACKING_BASE_URL is still localhost in non-dev environments
  const trackingUrl = process.env.TRACKING_BASE_URL || 'http://localhost:3000';
  if (trackingUrl.includes('localhost') && process.env.NODE_ENV === 'production') {
    logger.warn('TRACKING_BASE_URL is set to localhost — tracking pixels will not work in production!');
  }
})();

// ---------------------------------------------------------------------------
// Cron: every 30 seconds
// ---------------------------------------------------------------------------

const { isSchedulerEnabled } = require('./lib/schedulerFlag');
const schedulerEnabled = isSchedulerEnabled();
let sendTask;
let inboxTask;
let resetTask;

const DAY_MS = 86400000;
const STUCK_AFTER_MS = 15 * 60 * 1000;

/**
 * Put emails stuck in 'sending' (a crash mid-send) back in the queue. Only
 * ones claimed over 15 minutes ago: on Netlify several instances run at once,
 * and resetting one another instance is sending would send it twice.
 */
async function recoverStuckSends(db, now = Date.now()) {
  const cutoff = new Date(now - STUCK_AFTER_MS).toISOString();
  const stuck = await db.prepare(
    "UPDATE queue SET status = 'pending', claimed_at = NULL WHERE status = 'sending' AND (claimed_at IS NULL OR claimed_at < ?)"
  ).run(cutoff);
  if (stuck.changes > 0) logger.info({ count: stuck.changes }, 'Recovered stuck queue items');
  return stuck.changes || 0;
}

/** Today's sends and the plan limit for one account (cached per run). */
async function accountDailyCap(db, userId, cache) {
  if (!cache.has(userId)) {
    const { loadLimits } = require('./lib/limits');
    const row = await db.prepare('SELECT COALESCE(SUM(daily_sent), 0) AS n FROM accounts WHERE user_id = ?').get(userId);
    cache.set(userId, { sent: Number(row && row.n) || 0, limit: (await loadLimits(db, userId)).dailySends });
  }
  return cache.get(userId);
}

/**
 * Many failures in a short time usually means a blocked mailbox or a bad
 * list. Pause that account's sending campaigns before it hurts its senders
 * (and the platform's reputation); the owner can resume after fixing it.
 */
const SPIKE_WINDOW_MS = 60 * 60 * 1000;
const SPIKE_MIN_FAILED = 20;
const SPIKE_RATIO = 0.5;
async function pauseOnFailureSpike(db, userId, now = Date.now()) {
  if (!userId) return false;
  const since = new Date(now - SPIKE_WINDOW_MS).toISOString();
  const row = await db.prepare(`
    SELECT SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
           SUM(CASE WHEN status IN ('sent', 'failed') THEN 1 ELSE 0 END) AS total
    FROM queue WHERE user_id = ? AND COALESCE(sent_at, claimed_at, scheduled_at) >= ?
  `).get(userId, since);
  const failed = Number(row && row.failed) || 0;
  const total = Number(row && row.total) || 0;
  if (failed < SPIKE_MIN_FAILED || failed / Math.max(total, 1) < SPIKE_RATIO) return false;
  const paused = await db.prepare("UPDATE campaigns SET status = 'paused' WHERE user_id = ? AND status = 'sending'").run(userId);
  if (paused.changes > 0) {
    const { recordEvent } = require('./lib/events');
    await recordEvent(db, userId, 'sending.auto_paused', `${failed} of ${total} emails failed in the last hour; campaigns paused`);
    logger.warn({ userId, failed, total }, 'Failure spike: paused this account\'s campaigns');
  }
  return paused.changes > 0;
}

/** Zero daily_sent for mailboxes whose counter is from an earlier UTC day. */
async function resetDailyCountersIfNewDay(db, now = Date.now()) {
  const today = Math.floor(now / DAY_MS);
  const rows = await db.prepare('SELECT id, last_reset FROM accounts').all();
  let reset = 0;
  for (const row of rows) {
    const t = parseTime(row.last_reset);
    if (t === null || Math.floor(t / DAY_MS) < today) {
      await db.prepare('UPDATE accounts SET daily_sent = 0, last_reset = ? WHERE id = ?')
        .run(new Date(now).toISOString(), row.id);
      reset += 1;
    }
  }
  if (reset) logger.info({ reset }, 'Daily send counters reset');
  return reset;
}

/**
 * One worker step: reset counters on a new day, send what is due (first
 * emails and follow-ups), and check for replies at most every 5 minutes.
 * Runs every 30 s on the local server and every minute on Netlify
 * (netlify/functions/worker.js), so the live site sends on its own.
 */
async function runTick({ checkInbox = true, now = Date.now() } = {}) {
  const db = await getDb();
  const result = { reset: 0, inbox: null };
  result.reset = await resetDailyCountersIfNewDay(db, now);
  await recoverStuckSends(db, now);
  await processNextItem();

  if (checkInbox) {
    const row = await db.prepare("SELECT value FROM settings WHERE key = 'last_inbox_check'").get();
    const last = row ? Number(row.value) : 0;
    if (!last || now - last >= 5 * 60000) {
      await db.prepare(
        "INSERT INTO settings (key, value) VALUES ('last_inbox_check', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      ).run(String(now));
      const { syncInboxes } = require('./routes/inbox');
      const r = await syncInboxes();
      result.inbox = { newMessages: r.newMessages, failures: (r.failures || []).length };
      if (r.newMessages || (r.failures && r.failures.length)) {
        logger.info({ newMessages: r.newMessages, failures: r.failures }, 'Automatic inbox check');
      }
    }
  }
  return result;
}

// Timers only make sense in a long-running server; serverless hosts use the
// scheduled worker function instead.
const isServerless = !!(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.VERCEL);

if (schedulerEnabled && !isServerless) {
  sendTask = cron.schedule('*/30 * * * * *', async () => {
    try {
      await runTick({ checkInbox: false });
    } catch (err) {
      logger.error({ err }, 'Unexpected error in cron send task');
    }
  });

  // Daily reset of account send counters at midnight
  resetTask = cron.schedule('0 0 * * *', async () => {
    try {
      const db = await getDb();
      await resetDailyCountersIfNewDay(db);
    } catch (err) {
      logger.error({ err }, 'Counter reset error');
    }
  });

  // Check Gmail for prospect replies every 5 minutes, so a reply stops that
  // person's follow-ups without anyone pressing Sync.
  inboxTask = cron.schedule('*/5 * * * *', async () => {
    try {
      const { syncInboxes } = require('./routes/inbox');
      const result = await syncInboxes();
      if (result.newMessages || (result.failures && result.failures.length)) {
        logger.info({ newMessages: result.newMessages, failures: result.failures }, 'Automatic inbox check');
      }
    } catch (err) {
      logger.error({ err }, 'Automatic inbox check failed');
    }
  });

  logger.info('Email worker started (every 30s; inbox check every 5 min)');
} else {
  sendTask = { stop: () => {} };
  resetTask = { stop: () => {} };
  inboxTask = { stop: () => {} };
  logger.info(isServerless
    ? 'Serverless host: sending runs in the scheduled worker function.'
    : 'Email worker is disabled. Set DISABLE_SCHEDULER=false or remove the flag to enable it.');
}

function stopScheduler() {
  sendTask.stop();
  resetTask.stop();
  inboxTask.stop();
  logger.info('Email worker stopped');
}

module.exports = { processNextItem, runTick, isWithinSendingWindow, resetDailyCountersIfNewDay, recoverStuckSends, pauseOnFailureSpike, personalise, completeCampaignIfNoActiveQueue, stopScheduler };

