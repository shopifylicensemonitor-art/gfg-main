/**
 * routes/inbox.js — replies from the people you email.
 *
 *   GET  /api/inbox            → your replies, newest first (filters below), without their full text
 *   GET  /api/inbox/summary    → how many of each kind, and whether any mailbox can receive here
 *   POST /api/inbox/sync       → look for new replies now
 *   GET  /api/inbox/:id        → one reply in full, with who wrote it and what an answer goes out from
 *   POST /api/inbox/:id/read   → { is_read } (true when left out)
 *   POST /api/inbox/:id/reply  → { replyBody, replyHtml? }: answer in the same conversation
 */

const express = require('express');
const router = express.Router();
const { google } = require('../lib/google');
const { getDb } = require('../db');
const { stopFollowUpsForReply } = require('../lib/followUps');
const { optOut } = require('../lib/unsubscribe');
const { ensureFreshToken, getOAuth2Client, sendViaAccount } = require('./accounts');
const { ownerId, requireOwned } = require('../lib/ownership');
const { isoOrNull } = require('../lib/dashboard');
const { aliasesOf, ownsAddress, senderOf } = require('../lib/mailbox');
const { addressesIn, recordBounce, forgetBounce } = require('../lib/bounces');
const { sameMailboxKey } = require('../lib/addressRules');
const { readReply, isAutoReply, kindOfReply, firstWords } = require('../lib/replies');
const { settingsOf, incomingProblem, explainIncoming, newMessages: newInMailbox } = require('../lib/incoming');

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

/**
 * The email of ours this one answers, going by the message ids it names. An
 * answer from another address, or one that was forwarded on the way, can start
 * a conversation of its own in Gmail, but it still names our email.
 */
async function answeredEmail(db, userId, headers) {
  const ids = [...new Set(`${findHeaderValue(headers, 'In-Reply-To')} ${findHeaderValue(headers, 'References')}`.match(/<[^<>\s]+>/g) || [])].slice(-20);
  if (ids.length === 0) return null;
  return db.prepare(`SELECT LOWER(recipient_email) AS email, thread_id FROM queue
    WHERE user_id = ? AND sent_message_id IN (${ids.map(() => '?').join(', ')}) ORDER BY id DESC LIMIT 1`).get(userId, ...ids);
}

/**
 * Who wrote it. Some forwarding services and shared inboxes put their own
 * address in From and the real writer in one of these.
 */
function writersIn(headers) {
  return ['X-Original-From', 'X-Original-Sender', 'Reply-To'].map((name) => parseEmailAddress(findHeaderValue(headers, name))).filter((a) => a.includes('@'));
}

/** The machine-readable part of a bounce. */
function deliveryReport(payload) {
  if (!payload) return '';
  const own = /^message\/delivery-status/i.test(payload.mimeType || '') && payload.body && payload.body.data ? decodeBase64Url(payload.body.data) : '';
  // Gmail takes the report apart: each address is then a part whose lines are its headers.
  const lines = (payload.headers || []).filter((h) => /^(final-recipient|original-recipient|action|status|diagnostic-code)$/i.test(h.name)).map((h) => `${h.name}: ${h.value}`).join('\n');
  return [own, lines, ...(payload.parts || []).map(deliveryReport)].filter(Boolean).join('\n\n');
}

/** One Gmail mailbox's messages. Each is opened only when its turn comes. */
async function fromGmail(account, threads) {
  const oauth2 = getOAuth2Client();
  oauth2.setCredentials({ access_token: await ensureFreshToken(account) });
  const gmail = google.gmail({ version: 'v1', auth: oauth2 });
  return (await messagesToOpen(gmail, threads)).map((item) => ({
    id: String(item.id),
    open: async () => {
      const { data } = await gmail.users.messages.get({ userId: 'me', id: item.id, format: 'full' });
      return { ...data, id: String(data.id || item.id), threadId: data.threadId || null };
    },
  }));
}

const AFTER_REFUSAL_MS = 6 * 3600 * 1000;
const MAILBOXES_A_RUN = 15;
const AT_THE_SAME_TIME = 5;
const START_WITHIN_MS = 6000; // slow servers must not use up the live site's 30 seconds; the rest goes first next time

/** After a refused password, asking again every five minutes can get a mailbox locked. Check now always asks. */
const isDue = (account) => !(account.imap_problem === 'signin' && Date.now() - Date.parse(account.imap_checked_at) < AFTER_REFUSAL_MS);

/** Several other mailboxes at once: account id → { messages, skipped, state } or { error }. */
async function fromOtherMailboxes(db, accounts, userContext) {
  const found = new Map();
  const waiting = [...accounts];
  const started = Date.now();
  const readOne = async (account) => {
    const { spelling, known } = await userContext(account.user_id);
    const isKnown = (address) => known.has(address) || spelling.has(sameMailboxKey(address));
    return newInMailbox(settingsOf(account), {
      state: parseFields(account.imap_state),
      idFor: (messageId) => `imap:${account.user_id}:${messageId}`,
      wanted: async (headers) => {
        const from = parseEmailAddress(findHeaderValue(headers, 'From'));
        return isBounce(from) || isKnown(from) || writersIn(headers).some(isKnown) || Boolean(await answeredEmail(db, account.user_id, headers));
      },
    });
  };
  await Promise.all(Array.from({ length: AT_THE_SAME_TIME }, async () => {
    while (waiting.length && Date.now() - started < START_WITHIN_MS) {
      const account = waiting.shift();
      try {
        // Noted first: if this run is cut short, the next one starts with another mailbox.
        await db.prepare('UPDATE accounts SET imap_checked_at = ? WHERE id = ?').run(new Date().toISOString(), account.id);
        found.set(account.id, await readOne(account));
      } catch (error) {
        found.set(account.id, { error });
      }
    }
  }));
  return found;
}

/** How the last look into an other mailbox went. One failed connection says little, so it's named after two. */
async function saveOutcome(db, account, { state, error }) {
  const at = new Date().toISOString();
  if (!error) {
    await db.prepare('UPDATE accounts SET imap_state = ?, imap_checked_at = ?, imap_problem = NULL, imap_failures = 0 WHERE id = ?').run(JSON.stringify(state), at, account.id);
    return;
  }
  const failures = (Number(account.imap_failures) || 0) + 1;
  const problem = incomingProblem(error) === 'signin' ? 'signin' : failures > 1 ? 'connection' : account.imap_problem || null;
  await db.prepare('UPDATE accounts SET imap_checked_at = ?, imap_problem = ?, imap_failures = ? WHERE id = ?').run(at, problem, failures, account.id);
}

/** Bounces and out-of-office notes arrive in the same conversation, but nobody answered. */
const isAutomatic = (sender, subject, headers) => /^(mailer-daemon|postmaster)@/i.test(sender)
  || isAutoReply(subject, (name) => findHeaderValue(headers, name));

const isBounce = (sender) => /^(mailer-daemon|postmaster)@/i.test(sender);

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

/** Raised when labels are worked out differently, so saved replies get the new ones. */
const LABEL_VERSION = 1;

/** Labels used to look at your own words quoted under a reply too. Puts the saved ones right, a few at a time. */
async function relabel(db) {
  const old = await db.prepare('SELECT id, subject, body_text, body_html FROM inbox_messages WHERE message_id IS NOT NULL AND COALESCE(label_version, 0) < ? ORDER BY id DESC LIMIT 50').all(LABEL_VERSION);
  for (const m of old) {
    const kind = kindOfReply(readReply(m).text, { subject: m.subject, automatic: isAutoReply(m.subject) });
    await db.prepare('UPDATE inbox_messages SET sentiment = ?, label_version = ? WHERE id = ?').run(kind, LABEL_VERSION, m.id);
  }
}

const parseFields = (saved) => {
  try {
    return (typeof saved === 'string' ? JSON.parse(saved) : saved) || {};
  } catch (_) {
    return {};
  }
};

/** Who wrote it, as far as your contact lists know. */
async function contactsByEmail(db, userId, emails) {
  const wanted = [...new Set(emails.map((e) => e.toLowerCase()))];
  if (wanted.length === 0) return new Map();
  const rows = await db.prepare(
    `SELECT LOWER(email) AS email, list_name, fields FROM contacts WHERE user_id = ? AND LOWER(email) IN (${wanted.map(() => '?').join(', ')}) ORDER BY id DESC`
  ).all(userId, ...wanted);
  // Someone on several lists: the first one you saved them in.
  return new Map(rows.map((r) => [r.email, { list: r.list_name, fields: parseFields(r.fields) }]));
}

/** Who has these words in their name, store or another column, but not in the column's title. */
async function sendersNamed(db, userId, words) {
  const q = words.toLowerCase();
  const rows = await db.prepare(`SELECT LOWER(k.email) AS email, k.fields FROM contacts k WHERE k.user_id = ? AND LOWER(k.fields) LIKE ?
    AND LOWER(k.email) IN (SELECT LOWER(sender_email) FROM inbox_messages WHERE user_id = ?) LIMIT 2000`).all(userId, `%${q}%`, userId);
  return [...new Set(rows.filter((r) => Object.values(parseFields(r.fields)).join(' ').toLowerCase().includes(q)).map((r) => r.email))].slice(0, 500);
}

const aboutSender = (contact) => {
  const fields = contact ? contact.fields : {};
  return {
    contact_list: contact ? contact.list : null,
    contact_fields: fields,
    store_url: fields.store_url || fields.website || fields.domain || '',
    store_name: fields.store_name || fields.company || '',
  };
};

/**
 * GET /api/inbox — ?unread=1, ?sentiment=hot_lead|question|unsubscribe|out_of_office|neutral,
 * ?account_id=, ?campaign_id= (replies from that campaign's people), ?q= (name, address, store or subject).
 */
router.get('/', async (req, res) => {
  try {
    const db = await getDb();
    const limit = Math.max(1, Math.min(parseInt(req.query.limit, 10) || 50, 501));
    const userId = ownerId(req);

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
      const known = await sendersNamed(db, userId, String(req.query.q));
      where.push(`(LOWER(m.sender_email) LIKE ? OR LOWER(COALESCE(m.subject, '')) LIKE ?${known.length ? ` OR LOWER(m.sender_email) IN (${known.map(() => '?').join(', ')})` : ''})`);
      params.push(q, q, ...known);
    }

    const messages = await db.prepare(`
      SELECT m.id, m.account_id, m.sender_email, m.subject, m.body_text, m.sentiment, m.is_read, m.created_at, m.replied_at,
        CASE WHEN COALESCE(m.body_text, '') = '' THEN m.body_html END AS body_html, a.email AS account_email
      FROM inbox_messages m
      LEFT JOIN accounts a ON m.account_id = a.id
      WHERE ${where.join(' AND ')}
      ORDER BY m.created_at DESC, m.id DESC
      LIMIT ?
    `).all(...params, limit);

    const contacts = await contactsByEmail(db, userId, messages.map((m) => m.sender_email));
    res.json(messages.map(({ body_text, body_html, ...m }) => ({
      ...m,
      created_at: isoOrNull(m.created_at),
      snippet: firstWords(readReply({ body_text, body_html }).text),
      ...aboutSender(contacts.get(m.sender_email.toLowerCase())),
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/summary', async (req, res) => {
  try {
    const db = await getDb();
    const userId = ownerId(req);
    const rows = await db.prepare('SELECT sentiment, COUNT(*) AS n, SUM(CASE WHEN COALESCE(is_read, 0) = 0 THEN 1 ELSE 0 END) AS unread FROM inbox_messages WHERE user_id = ? GROUP BY sentiment').all(userId);
    const total = (key) => rows.reduce((sum, r) => sum + Number(r[key] || 0), 0);
    const boxes = await db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE user_id = ? AND status = 'active' AND (type IN ('oauth', 'google') OR (type = 'smtp' AND COALESCE(imap_host, '') <> ''))").get(userId);
    res.json({
      all: total('n'), unread: total('unread'),
      kinds: Object.fromEntries(rows.map((r) => [r.sentiment || 'neutral', Number(r.n)])),
      can_receive: Number(boxes.n) > 0,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/inbox/sync — Trigger email receiving sync for connected accounts
 */
/**
 * Import prospect replies from every active mailbox we can read. Used by the
 * Check now button and, every few minutes, by the scheduler so replies stop
 * follow-ups without anyone clicking anything.
 */
async function syncInboxes({ userId = null } = {}) {
    const db = await getDb();
    await relabel(db);
    // The Check now button checks your own mailboxes; the worker checks everyone's
    // (each message is filed under the mailbox owner's account).
    const readable = userId
      ? await db.prepare("SELECT * FROM accounts WHERE status = 'active' AND (type IN ('oauth', 'google') OR (type = 'smtp' AND COALESCE(imap_host, '') <> '')) AND user_id = ?").all(userId)
      : await db.prepare(`SELECT * FROM accounts WHERE status = 'active' AND (type IN ('oauth', 'google') OR (type = 'smtp' AND COALESCE(imap_host, '') <> ''))
          AND user_id IN (SELECT id FROM users WHERE COALESCE(status, 'active') = 'active')`).all();
    // Other mailboxes take longer, so a run does the ones that waited longest.
    const others = readable.filter((a) => a.type === 'smtp' && a.user_id && (userId || isDue(a)))
      .sort((a, b) => String(a.imap_checked_at || '').localeCompare(String(b.imap_checked_at || ''))).slice(0, MAILBOXES_A_RUN);
    const accounts = [...readable.filter((a) => a.type !== 'smtp'), ...others];

    if (!Array.isArray(accounts) || accounts.length === 0) {
      return {
        status: 200,
        success: true,
        message: 'No active mailbox to read replies from.',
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
          spelling: new Map([...known].map((e) => [sameMailboxKey(e), e])),
          saved: new Set((await db.prepare('SELECT message_id FROM inbox_messages WHERE user_id = ? AND message_id IS NOT NULL').all(ownerUserId))
            .concat(await db.prepare('SELECT message_id FROM bounces WHERE user_id = ? AND message_id IS NOT NULL').all(ownerUserId))
            .map((m) => String(m.message_id))),
          // Mail between your own mailboxes (tests, seeds) is never a prospect reply.
          ownMailboxes: new Set((await db.prepare('SELECT email, aliases FROM accounts WHERE user_id = ?').all(ownerUserId))
            .flatMap((a) => [String(a.email || '').toLowerCase(), ...aliasesOf(a).map((x) => x.email)])),
        });
      }
      return perUser.get(ownerUserId);
    }

    const other = await fromOtherMailboxes(db, others, userContext);

    for (const account of accounts) {
      const isOther = account.type === 'smtp';
      try {
        if (!account.user_id) continue;
        const { known, spelling, saved, ownMailboxes } = await userContext(account.user_id);
        const read = other.get(account.id);
        if (isOther && !read) continue; // no time left for it now
        if (read && read.error) throw read.error;
        if (read) skippedUnknown += read.skipped;

        const threads = await emailedThreads(db, account.id);
        for (const item of read ? read.messages : await fromGmail(account, threads)) {
          if (saved.has(item.id)) continue;

          const message = item.open ? await item.open() : item;
          const payload = message.payload || {};
          const headers = Array.isArray(payload.headers) ? payload.headers : [];
          const from = findHeaderValue(headers, 'From');
          const to = findHeaderValue(headers, 'To') || account.email;
          const subject = findHeaderValue(headers, 'Subject') || '';

          let writtenFrom = parseEmailAddress(from) || '';
          // The address we know them by, when it's spelled differently.
          const knownAs = (address) => (known.has(address) ? address : spelling.get(sameMailboxKey(address)));
          // Passed on by a service or a shared inbox: go by the person behind it, if we know them.
          if (!isBounce(writtenFrom) && !knownAs(writtenFrom)) {
            const behind = writersIn(headers).find((a) => !ownMailboxes.has(a) && knownAs(a));
            if (behind) writtenFrom = behind;
          }
          const sender_email = knownAs(writtenFrom) || writtenFrom;
          const recipient_email = parseEmailAddress(to) || account.email;
          const messageId = message.id;

          const { threadId } = message;
          const answers = threads.has(String(threadId)) ? null : await answeredEmail(db, account.user_id, headers);
          const emailed = threads.get(String(threadId)) || (answers && answers.email);
          const ourThread = (answers && answers.thread_id) || threadId;

          const automatic = isAutomatic(sender_email, subject, headers);

          // Only import mail from prospects: imported contacts, people we have emailed,
          // or whoever answers in a conversation our email started.
          // Everything else in the mailbox stays private.
          // Mail from this or any other of the owner's mailboxes is not a prospect reply.
          if (ownMailboxes.has(writtenFrom) || ownMailboxes.has(sender_email)) continue;
          // Our email came back: whoever it was for is remembered as not existing.
          // Only for people we really emailed, and only as an answer to that email.
          if (isBounce(sender_email)) {
            const { body_text } = extractMessageBody(payload);
            const failed = !emailed ? [] : addressesIn({ report: deliveryReport(payload), failed: findHeaderValue(headers, 'X-Failed-Recipients'), text: body_text }).map(knownAs).filter(Boolean);
            for (const address of failed) {
              await recordBounce(db, account.user_id, address, { messageId });
              await db.prepare("INSERT INTO logs (account_id, recipient_email, status, message, user_id) VALUES (?, ?, 'failed', ?, ?)")
                .run(account.id, address, 'It came back: this address doesn’t exist.', account.user_id);
            }
            if (failed.length) saved.add(messageId);
            else skippedUnknown += 1;
            continue;
          }
          if (!known.has(sender_email) && (!emailed || automatic)) {
            skippedUnknown += 1;
            continue;
          }
          const rfcMessageId = findHeaderValue(headers, 'Message-ID') || findHeaderValue(headers, 'Message-Id') || null;

          const { body_text, body_html } = extractMessageBody(payload);
          const sentiment = kindOfReply(readReply({ body_text, body_html }).text, { subject, automatic });
          // When it arrived, not when we found it.
          const arrived = new Date(Number(message.internalDate) || Date.now()).toISOString().replace('T', ' ').replace(/\.\d+/, '');

          const insertResult = await db.prepare(`
            INSERT INTO inbox_messages
              (account_id, sender_email, recipient_email, subject, body_text, body_html, sentiment, message_id, thread_id, rfc_message_id, user_id, created_at, label_version)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(message_id) DO NOTHING
          `).run(account.id, sender_email, recipient_email, subject, body_text, body_html, sentiment, messageId, threadId, rfcMessageId, account.user_id, arrived, LABEL_VERSION);

          if (insertResult && insertResult.changes > 0) {
            newMessages += 1;
            await forgetBounce(db, account.user_id, sender_email);
            // An out-of-office note is shown, but nobody answered yet: their follow-ups go on.
            if (automatic) continue;
            // A reply stops that prospect's follow-ups in the owner's campaigns.
            await stopFollowUpsForReply(db, sender_email, account.user_id, ourThread);
            // They answered from another address: stop the ones to the address we emailed.
            if (emailed && emailed !== sender_email) await stopFollowUpsForReply(db, emailed, account.user_id, ourThread);
            // A mail app's Unsubscribe button sends an email with just this subject when there is no one-click link.
            if (/^\s*unsubscribe\s*$/i.test(subject)) {
              await optOut(db, account.user_id, sender_email, 'email');
              if (emailed && emailed !== sender_email) await optOut(db, account.user_id, emailed, 'email');
            }
          }
        }

        if (read) await saveOutcome(db, account, read);
        syncedAccounts += 1;
      } catch (accountErr) {
        logger.warn({ err: accountErr, account: account.email }, 'Inbox sync failed for one account');
        if (isOther) await saveOutcome(db, account, { error: accountErr });
        failures.push({
          account: account.email,
          error: isOther ? explainIncoming(accountErr) : isScopeError(accountErr) ? READ_SCOPE_MISSING : String(accountErr.message || accountErr),
        });
      }
    }

    const parts = [`Checked ${syncedAccounts} of ${accounts.length} ${accounts.length === 1 ? 'mailbox' : 'mailboxes'}, ${newMessages} new ${newMessages === 1 ? 'email' : 'emails'}.`];
    if (skippedUnknown) parts.push(`Left in your mailbox: ${skippedUnknown} from people who aren’t your contacts.`);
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
 * The address to answer from: the one they wrote to when it's one of the
 * mailbox's own, so the conversation keeps the same name.
 */
const answerAddress = (account, msg) => senderOf(account, ownsAddress(account, msg.recipient_email) ? msg.recipient_email : undefined).email;

/** What an answer goes out from: the mailbox that got the message. Never another one without saying so. */
async function replyFrom(db, msg, userId) {
  const own = msg.account_id ? await db.prepare('SELECT * FROM accounts WHERE id = ? AND user_id = ?').get(msg.account_id, userId) : null;
  if (own) {
    return own.status === 'active' ? { account: own }
      : { account: own, problem: `${own.email} can’t send right now. Turn it on under Sender Accounts to answer from it.` };
  }
  // That mailbox was removed. The first active one takes over, and the page says which.
  const other = await db.prepare("SELECT * FROM accounts WHERE user_id = ? AND status = 'active' ORDER BY id ASC LIMIT 1").get(userId);
  return other ? { account: other } : { account: null, problem: 'Connect a mailbox under Sender Accounts to answer.' };
}

const oneMessage = (db, req) => db.prepare('SELECT * FROM inbox_messages WHERE id = ? AND user_id = ?').get(req.params.id, ownerId(req));

router.get('/:id', async (req, res) => {
  try {
    const db = await getDb();
    const userId = ownerId(req);
    const msg = await oneMessage(db, req);
    if (!msg) return res.status(404).json({ error: 'Message not found.' });
    const sender = msg.sender_email.toLowerCase();
    const contacts = await contactsByEmail(db, userId, [sender]);
    const { account, problem } = await replyFrom(db, msg, userId);
    const received = msg.account_id ? await db.prepare('SELECT email FROM accounts WHERE id = ? AND user_id = ?').get(msg.account_id, userId) : null;
    const campaign = await db.prepare(`SELECT c.id, c.name FROM queue q JOIN campaigns c ON c.id = q.campaign_id
      WHERE c.user_id = ? AND q.status = 'sent' AND (LOWER(q.recipient_email) = ? OR q.thread_id = ?)
      ORDER BY CASE WHEN q.thread_id = ? THEN 0 ELSE 1 END, q.id DESC LIMIT 1`).get(userId, sender, msg.thread_id, msg.thread_id);
    const stopped = await db.prepare('SELECT email FROM suppressions WHERE user_id = ? AND email = ?').get(userId, sender);
    res.json({
      id: msg.id, account_id: msg.account_id, account_email: received ? received.email : null, sender_email: msg.sender_email,
      subject: msg.subject, sentiment: msg.sentiment, is_read: msg.is_read, created_at: isoOrNull(msg.created_at),
      ...readReply(msg),
      replied_at: msg.replied_at, reply_text: msg.reply_text,
      reply_from: account ? answerAddress(account, msg) : null, reply_problem: problem || null,
      campaign: campaign || null, do_not_contact: Boolean(stopped),
      ...aboutSender(contacts.get(sender)),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/read', async (req, res) => {
  try {
    const db = await getDb();
    const read = !(req.body && req.body.is_read === false);
    await db.prepare('UPDATE inbox_messages SET is_read = ? WHERE id = ? AND user_id = ?').run(read ? 1 : 0, req.params.id, ownerId(req));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/reply', async (req, res) => {
  const replyBody = String((req.body && req.body.replyBody) || '').trim();
  if (!replyBody) return res.status(400).json({ error: 'Write your answer first.' });
  const replyHtml = typeof req.body.replyHtml === 'string' ? req.body.replyHtml.trim().slice(0, 500_000) : '';

  try {
    const db = await getDb();
    const userId = ownerId(req);
    const msg = await oneMessage(db, req);
    if (!msg) return res.status(404).json({ error: 'Message not found.' });
    const { account, problem } = await replyFrom(db, msg, userId);
    if (problem) return res.status(400).json({ error: problem });

    const baseSubject = String(msg.subject || '').trim();
    const subject = /^re:/i.test(baseSubject) ? baseSubject : `Re: ${baseSubject || '(no subject)'}`;
    const escaped = replyBody
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/\r?\n/g, '<br/>');
    const headers = msg.rfc_message_id
      ? { 'In-Reply-To': msg.rfc_message_id, References: msg.rfc_message_id }
      : {};
    const sameGmailAccount = account.type !== 'smtp' && account.id === msg.account_id;

    await sendViaAccount(account, {
      to: msg.sender_email,
      subject,
      html: replyHtml || `<p>${escaped}</p>`,
      headers,
      threadId: sameGmailAccount ? msg.thread_id : undefined,
      address: answerAddress(account, msg),
    });

    // First of all what stops it from being sent twice.
    await db.prepare('UPDATE inbox_messages SET is_read = 1, replied_at = ?, reply_text = ? WHERE id = ? AND user_id = ?').run(new Date().toISOString(), replyBody, msg.id, userId);
    await db.prepare('UPDATE accounts SET daily_sent = daily_sent + 1 WHERE id = ?').run(account.id);
    await db.prepare(`
      INSERT INTO logs (account_id, recipient_email, status, message, user_id)
      VALUES (?, ?, 'replied', ?, ?)
    `).run(account.id, msg.sender_email, `Reply sent to ${msg.sender_email}`, userId);

    res.json({ success: true, message: `Reply sent to ${msg.sender_email} from ${answerAddress(account, msg)}.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.syncInboxes = syncInboxes;

module.exports = router;
