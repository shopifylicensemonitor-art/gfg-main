/**
 * routes/inbox.js — Two-Way Email Receiving, Lead Association, & Unified Inbox API
 *
 * Handles:
 *   GET  /api/inbox          → Fetch received prospect emails with enriched contact dossiers
 *   POST /api/inbox/sync     → Trigger inbox sync for active sender accounts
 *   POST /api/inbox/:id/read → Mark message as read
 *   POST /api/inbox/:id/reply → Send reply to prospect via assigned account
 */

const express = require('express');
const router = express.Router();
const { google } = require('../lib/google');
const { getDb } = require('../db');
const { stopFollowUpsForReply } = require('../lib/followUps');
const { optOut } = require('../lib/unsubscribe');
const { ensureFreshToken, getOAuth2Client, sendViaAccount } = require('./accounts');
const { ownerId, requireOwned } = require('../lib/ownership');

// /:id routes work only on messages in the signed-in user's inbox.
router.param('id', requireOwned('inbox_messages', { notFound: 'Message not found.' }));

const READ_SCOPE_MISSING =
  'Gmail did not allow reading this mailbox. Reconnect it on Sender Accounts (Connect Gmail) and allow reading email.';

function isScopeError(err) {
  const msg = String((err && err.message) || '');
  return /insufficient authentication scopes|insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(msg)
    || (err && (err.code === 403 || err.status === 403));
}

/** One user's prospects (lower-cased): their contacts and anyone they emailed. */
async function knownAddresses(db, userId) {
  const rows = [
    ...(await db.prepare('SELECT DISTINCT LOWER(email) AS e FROM contacts WHERE user_id = ?').all(userId)),
    ...(await db.prepare('SELECT DISTINCT LOWER(recipient_email) AS e FROM logs WHERE user_id = ?').all(userId)),
    ...(await db.prepare('SELECT DISTINCT LOWER(recipient_email) AS e FROM queue WHERE user_id = ?').all(userId)),
  ];
  return new Set(rows.map((r) => r.e).filter(Boolean));
}
const logger = require('../logger');

/** Gmail ignores dots and anything after a plus, so one person can write from a differently spelled address. */
function samePersonKey(email) {
  const [name, domain] = String(email || '').toLowerCase().split('@');
  if (domain !== 'gmail.com' && domain !== 'googlemail.com') return `${name}@${domain}`;
  return `${name.split('+')[0].replace(/\./g, '')}@gmail.com`;
}

/** The conversations our emails started in one mailbox: thread id → who we emailed. */
async function emailedThreads(db, accountId) {
  const rows = await db.prepare(
    'SELECT DISTINCT thread_id, recipient_email FROM queue WHERE account_id = ? AND thread_id IS NOT NULL'
  ).all(accountId);
  return new Map(rows.map((r) => [String(r.thread_id), String(r.recipient_email).toLowerCase()]));
}

/**
 * Which messages to open: unread ones (a contact may write on their own), and
 * anything in a conversation we started, also when it was already read in
 * Gmail. For the second kind Gmail only tells us ids until one matches.
 */
async function messagesToOpen(gmail, threads) {
  const unread = await gmail.users.messages.list({
    userId: 'me',
    // Prospect replies sometimes land in Spam; look there too (other spam is ignored below).
    q: 'is:unread (in:inbox OR in:spam)',
    includeSpamTrash: true,
    maxResults: 50,
  });
  const found = new Map((unread.data.messages || []).filter((m) => m && m.id).map((m) => [m.id, m]));

  let pageToken;
  for (let page = 0; threads.size && page < 4; page += 1) {
    const recent = await gmail.users.messages.list({
      userId: 'me',
      q: 'newer_than:30d -in:sent -in:drafts -in:trash',
      includeSpamTrash: true,
      maxResults: 500,
      pageToken,
    });
    for (const m of recent.data.messages || []) {
      if (m && m.id && threads.has(String(m.threadId))) found.set(m.id, m);
    }
    pageToken = recent.data.nextPageToken;
    if (!pageToken) break;
  }
  return [...found.values()];
}

/** Bounces and out-of-office notes arrive in the same conversation, but nobody answered. */
function isAutomatic(sender, headers) {
  if (/^(mailer-daemon|postmaster)@/i.test(sender)) return true;
  const auto = findHeaderValue(headers, 'Auto-Submitted').trim().toLowerCase();
  return Boolean(auto) && auto !== 'no';
}

/**
 * Decode Gmail API base64url payload into UTF-8 text.
 */
function decodeBase64Url(data = '') {
  let base64 = data.replace(/-/g, '+').replace(/_/g, '/');
  const pad = base64.length % 4;
  if (pad === 2) base64 += '==';
  else if (pad === 3) base64 += '=';
  else if (pad === 1) base64 += '===';
  try {
    return Buffer.from(base64, 'base64').toString('utf-8');
  } catch (_) {
    return '';
  }
}

function parseEmailAddress(value = '') {
  const emailMatch = /<([^>]+)>/.exec(value);
  if (emailMatch && emailMatch[1]) {
    return emailMatch[1].trim().toLowerCase();
  }
  return value.split(',')[0].trim().toLowerCase();
}

function findHeaderValue(headers = [], name) {
  const header = headers.find((item) => String(item.name).toLowerCase() === name.toLowerCase());
  return header ? String(header.value || '') : '';
}

function extractMessageBody(payload) {
  const result = { body_text: '', body_html: '' };
  if (!payload) return result;

  if (payload.body && payload.body.data) {
    const decoded = decodeBase64Url(payload.body.data);
    if (payload.mimeType === 'text/plain') {
      result.body_text = decoded;
    } else if (payload.mimeType === 'text/html') {
      result.body_html = decoded;
    } else if (!result.body_text) {
      result.body_text = decoded;
    }
  }

  if (Array.isArray(payload.parts)) {
    for (const part of payload.parts) {
      const child = extractMessageBody(part);
      if (child.body_text && !result.body_text) {
        result.body_text = child.body_text;
      }
      if (child.body_html && !result.body_html) {
        result.body_html = child.body_html;
      }
    }
  }

  return result;
}

/**
 * Simple AI / Keyword Sentiment Classifier for incoming replies.
 */
function classifySentiment(text = '', subject = '') {
  const combined = (subject + ' ' + text).toLowerCase();
  
  if (
    combined.includes('unsubscribe') ||
    combined.includes('remove me') ||
    combined.includes('stop emailing') ||
    combined.includes('take me off') ||
    combined.includes('not interested')
  ) {
    return 'unsubscribe';
  }

  if (
    combined.includes('interested') ||
    combined.includes('call') ||
    combined.includes('meeting') ||
    combined.includes('schedule') ||
    combined.includes('pricing') ||
    combined.includes('demo') ||
    combined.includes('sounds good') ||
    combined.includes('send over') ||
    combined.includes('tell me more')
  ) {
    return 'hot_lead';
  }

  if (
    combined.includes('?') ||
    combined.includes('how') ||
    combined.includes('what') ||
    combined.includes('who')
  ) {
    return 'question';
  }

  return 'neutral';
}

/**
 * GET /api/inbox — Fetch all received prospect messages with linked contact fields
 */
router.get('/', async (req, res) => {
  try {
    const db = await getDb();
    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 500);
    const userId = ownerId(req);

    // Filters: ?unread=1, ?sentiment=positive|neutral|negative, ?account_id=,
    // ?campaign_id= (replies from that campaign's recipients), ?q= (sender or subject).
    const where = ['m.user_id = ?'];
    const params = [userId];
    if (req.query.unread === '1' || req.query.unread === 'true') where.push('COALESCE(m.is_read, 0) = 0');
    if (req.query.sentiment) { where.push('m.sentiment = ?'); params.push(String(req.query.sentiment)); }
    if (req.query.account_id) { where.push('m.account_id = ?'); params.push(Number(req.query.account_id)); }
    if (req.query.campaign_id) {
      where.push(`EXISTS (SELECT 1 FROM campaign_recipients r JOIN campaigns c ON c.id = r.campaign_id
        WHERE r.campaign_id = ? AND c.user_id = ? AND LOWER(r.recipient_email) = LOWER(m.sender_email))`);
      params.push(Number(req.query.campaign_id), userId);
    }
    if (req.query.q) {
      const q = `%${String(req.query.q).toLowerCase()}%`;
      where.push('(LOWER(m.sender_email) LIKE ? OR LOWER(COALESCE(m.subject, \'\')) LIKE ?)');
      params.push(q, q);
    }

    const messages = await db.prepare(`
      SELECT m.*, a.email as account_email
      FROM inbox_messages m
      LEFT JOIN accounts a ON m.account_id = a.id
      WHERE ${where.join(' AND ')}
      ORDER BY m.id DESC
      LIMIT ?
    `).all(...params, limit);

    // Enrich messages with linked contact dossier details from contacts table
    const enriched = await Promise.all(
      messages.map(async (msg) => {
        const sender = msg.sender_email.toLowerCase();
        const contactRow = await db.prepare(
          'SELECT list_name, fields FROM contacts WHERE LOWER(email) = ? AND user_id = ? LIMIT 1'
        ).get(sender, userId);

        let fields = {};
        if (contactRow && contactRow.fields) {
          try {
            fields = JSON.parse(contactRow.fields);
          } catch (_) {}
        }

        return {
          ...msg,
          contact_list: contactRow ? contactRow.list_name : 'Unknown List',
          contact_fields: fields,
          store_url: fields.store_url || fields.website || fields.domain || '',
          store_name: fields.store_name || fields.company || '',
        };
      })
    );

    res.json(enriched);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/inbox/sync — Trigger email receiving sync for connected accounts
 */
/**
 * Import prospect replies from every active Gmail sender. Used by the
 * Sync button and, every few minutes, by the scheduler so replies stop
 * follow-ups without anyone clicking anything.
 */
async function syncInboxes({ userId = null } = {}) {
    const db = await getDb();
    // The Sync button checks your own mailboxes; the worker checks everyone's
    // (each message is filed under the mailbox owner's account).
    const accounts = userId
      ? await db.prepare("SELECT * FROM accounts WHERE status = 'active' AND type IN ('oauth', 'google') AND user_id = ?").all(userId)
      : await db.prepare(`SELECT a.* FROM accounts a JOIN users u ON u.id = a.user_id
          WHERE a.status = 'active' AND a.type IN ('oauth', 'google') AND COALESCE(u.status, 'active') = 'active'`).all();

    if (!Array.isArray(accounts) || accounts.length === 0) {
      return {
        status: 200,
        success: true,
        message: 'No active Gmail sender accounts to sync.',
        syncedAccounts: 0,
        newMessages: 0,
        skippedUnknown: 0,
        failures: [],
      };
    }

    let syncedAccounts = 0;
    let newMessages = 0;
    let skippedUnknown = 0;
    const failures = [];
    // Each account's prospects and own mailboxes, worked out once per run.
    const perUser = new Map();
    async function userContext(ownerUserId) {
      if (!perUser.has(ownerUserId)) {
        const known = await knownAddresses(db, ownerUserId);
        perUser.set(ownerUserId, {
          known,
          spelling: new Map([...known].map((e) => [samePersonKey(e), e])),
          saved: new Set((await db.prepare('SELECT message_id FROM inbox_messages WHERE user_id = ? AND message_id IS NOT NULL').all(ownerUserId))
            .map((m) => String(m.message_id))),
          // Mail between your own mailboxes (tests, seeds) is never a prospect reply.
          ownMailboxes: new Set((await db.prepare('SELECT email FROM accounts WHERE user_id = ?').all(ownerUserId))
            .map((a) => String(a.email || '').toLowerCase())),
        });
      }
      return perUser.get(ownerUserId);
    }

    for (const account of accounts) {
      try {
        if (!account.user_id) continue;
        const { known, spelling, saved, ownMailboxes } = await userContext(account.user_id);
        const accessToken = await ensureFreshToken(account);
        const oauth2 = getOAuth2Client();
        oauth2.setCredentials({ access_token: accessToken });
        const gmail = google.gmail({ version: 'v1', auth: oauth2 });

        const threads = await emailedThreads(db, account.id);
        for (const item of await messagesToOpen(gmail, threads)) {
          if (saved.has(String(item.id))) continue;

          const messageResponse = await gmail.users.messages.get({
            userId: 'me',
            id: item.id,
            format: 'full',
          });

          const payload = messageResponse.data.payload || {};
          const headers = Array.isArray(payload.headers) ? payload.headers : [];
          const from = findHeaderValue(headers, 'From');
          const to = findHeaderValue(headers, 'To') || account.email;
          const subject = findHeaderValue(headers, 'Subject') || '';

          const writtenFrom = parseEmailAddress(from) || '';
          // The address we know them by, when Gmail spells it differently.
          const sender_email = known.has(writtenFrom) ? writtenFrom : spelling.get(samePersonKey(writtenFrom)) || writtenFrom;
          const recipient_email = parseEmailAddress(to) || account.email;
          const messageId = String(messageResponse.data.id || item.id);

          const threadId = messageResponse.data.threadId || null;
          const emailed = threads.get(String(threadId));

          // Only import mail from prospects: imported contacts, people we have emailed,
          // or whoever answers in a conversation our email started.
          // Everything else in the mailbox stays private.
          // Mail from this or any other of the owner's mailboxes is not a prospect reply.
          if (ownMailboxes.has(writtenFrom) || ownMailboxes.has(sender_email)) continue;
          if (!known.has(sender_email) && (!emailed || isAutomatic(sender_email, headers))) {
            skippedUnknown += 1;
            continue;
          }
          const rfcMessageId = findHeaderValue(headers, 'Message-ID') || findHeaderValue(headers, 'Message-Id') || null;

          const { body_text, body_html } = extractMessageBody(payload);
          const sentiment = classifySentiment(body_text || body_html, subject);

          const insertResult = await db.prepare(`
            INSERT INTO inbox_messages
              (account_id, sender_email, recipient_email, subject, body_text, body_html, sentiment, message_id, thread_id, rfc_message_id, user_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(message_id) DO NOTHING
          `).run(account.id, sender_email, recipient_email, subject, body_text, body_html, sentiment, messageId, threadId, rfcMessageId, account.user_id);

          if (insertResult && insertResult.changes > 0) {
            newMessages += 1;
            // A reply stops that prospect's follow-ups in the owner's campaigns.
            await stopFollowUpsForReply(db, sender_email, account.user_id, threadId);
            // They answered from another address: stop the ones to the address we emailed.
            if (emailed && !known.has(sender_email)) await stopFollowUpsForReply(db, emailed, account.user_id, threadId);
            // A mail app's Unsubscribe button sends an email with just this subject when there is no one-click link.
            if (/^\s*unsubscribe\s*$/i.test(subject)) {
              await optOut(db, account.user_id, sender_email, 'email');
              if (emailed && !known.has(sender_email)) await optOut(db, account.user_id, emailed, 'email');
            }
          }
        }

        syncedAccounts += 1;
      } catch (accountErr) {
        logger.warn({ err: accountErr, account: account.email }, 'Inbox sync failed for one account');
        failures.push({
          account: account.email,
          error: isScopeError(accountErr) ? READ_SCOPE_MISSING : String(accountErr.message || accountErr),
        });
      }
    }

    const parts = [`Synced ${syncedAccounts} of ${accounts.length} Gmail account(s). ${newMessages} new message(s) imported.`];
    if (skippedUnknown) parts.push(`${skippedUnknown} other email(s) from senders who are not your contacts were left in Gmail.`);
    if (failures.length) parts.push(failures.map((f) => `${f.account}: ${f.error}`).join(' '));

    return {
      status: syncedAccounts === 0 && failures.length ? 502 : 200,
      success: failures.length === 0,
      message: parts.join(' '),
      syncedAccounts,
      newMessages,
      skippedUnknown,
      failures,
    };
}

router.post('/sync', async (req, res) => {
  try {
    const { status, ...result } = await syncInboxes({ userId: ownerId(req) });
    res.status(status).json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/inbox/:id/read — Mark message as read
 */
router.post('/:id/read', async (req, res) => {
  try {
    const db = await getDb();
    await db.prepare('UPDATE inbox_messages SET is_read = 1 WHERE id = ? AND user_id = ?').run(req.params.id, ownerId(req));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/inbox/:id/reply — Send reply to a prospect message
 */
router.post('/:id/reply', async (req, res) => {
  const { replyBody } = req.body;
  if (!replyBody) return res.status(400).json({ error: 'replyBody is required.' });

  try {
    const db = await getDb();
    const userId = ownerId(req);
    const msg = await db.prepare('SELECT * FROM inbox_messages WHERE id = ? AND user_id = ?').get(req.params.id, userId);
    if (!msg) return res.status(404).json({ error: 'Message not found.' });

    // Reply from the mailbox that received the message (or your first active one).
    let account = msg.account_id
      ? await db.prepare("SELECT * FROM accounts WHERE id = ? AND user_id = ? AND status = 'active'").get(msg.account_id, userId)
      : null;
    if (!account) {
      account = await db.prepare("SELECT * FROM accounts WHERE user_id = ? AND status = 'active' ORDER BY id ASC LIMIT 1").get(userId);
    }
    if (!account) return res.status(400).json({ error: 'No active sender account to reply from.' });

    const baseSubject = String(msg.subject || '').trim();
    const subject = /^re:/i.test(baseSubject) ? baseSubject : `Re: ${baseSubject || '(no subject)'}`;
    const escaped = String(replyBody)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/\r?\n/g, '<br/>');
    const headers = msg.rfc_message_id
      ? { 'In-Reply-To': msg.rfc_message_id, References: msg.rfc_message_id }
      : {};
    const sameGmailAccount = account.type !== 'smtp' && account.id === msg.account_id;

    await sendViaAccount(account, {
      to: msg.sender_email,
      subject,
      html: `<p>${escaped}</p>`,
      headers,
      threadId: sameGmailAccount ? msg.thread_id : undefined,
    });

    await db.prepare('UPDATE accounts SET daily_sent = daily_sent + 1 WHERE id = ?').run(account.id);
    await db.prepare(`
      INSERT INTO logs (account_id, recipient_email, status, message, user_id)
      VALUES (?, ?, 'replied', ?, ?)
    `).run(account.id, msg.sender_email, `Reply sent to ${msg.sender_email}`, userId);

    // Mark as read
    await db.prepare('UPDATE inbox_messages SET is_read = 1 WHERE id = ? AND user_id = ?').run(req.params.id, userId);

    res.json({ success: true, message: `Reply sent to ${msg.sender_email} from ${account.email}.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.syncInboxes = syncInboxes;

module.exports = router;
