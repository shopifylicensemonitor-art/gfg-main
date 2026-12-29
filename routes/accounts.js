/**
 * routes/accounts.js — Gmail account management + OAuth2 flow.
 *
 * Endpoints:
 *   GET    /api/accounts           → List all connected accounts
 *   POST   /api/accounts/auth-url  → Get Google OAuth consent URL
 *   GET    /api/accounts/callback  → Handle OAuth callback
 *   DELETE /api/accounts/:id       → Remove an account
 *   POST   /api/accounts/:id/test  → Send a test email
 *   POST   /api/accounts/:id/check → See if it still works
 *   POST   /api/accounts/:id/addresses/refresh → Ask Gmail which addresses it may send from
 *   PUT    /api/accounts/:id/addresses → { send_as, reply_to }
 */

const express = require('express');
const router = express.Router();
const { google } = require('../lib/google');
const nodemailer = require('nodemailer');
const crypto = require('crypto');
const { getDb } = require('../db');
const { pacingFor, gapBounds, validatePacing, parseTime } = require('../lib/sendPacing');
const {
  isGoogleConfigured,
  NOT_CONFIGURED_MESSAGE,
  redirectUriFor,
  createOAuth2Client,
} = require('../lib/googleOAuth');
const { resolveSmtpSecurity, explainSmtpError } = require('../lib/smtpConfig');
const jwt = require('jsonwebtoken');
const { ownerId, requireOwned } = require('../lib/ownership');
const { loadLimits } = require('../lib/limits');
const { recordEvent } = require('../lib/events');
const { encrypt, decrypt } = require('../lib/secrets');
const { htmlToText } = require('../lib/plainText');
const { withFonts } = require('../lib/emailFonts');
const { gmailResultPage } = require('../lib/simplePage');
const { settingsOf, receives, explainIncoming, tryIncoming, findIncoming } = require('../lib/incoming');
const { aliasesOf, ownsAddress, senderOf, refreshAliases, adoptGmailSetup, checkMailbox } = require('../lib/mailbox');

// Every /:id route below works only on a mailbox the signed-in user owns.
router.param('id', requireOwned('accounts', { notFound: 'Account not found.' }));

/**
 * Can this user add (or reconnect) this mailbox address?
 * A mailbox belongs to one account only, and new ones count against the limit.
 */
async function checkMailboxOwner(db, userId, email) {
  const existing = await db.prepare('SELECT id, user_id FROM accounts WHERE LOWER(email) = ?').get(String(email).toLowerCase());
  if (existing && existing.user_id !== userId) {
    return { error: 'This mailbox is already connected to another Peak Xender account.' };
  }
  if (!existing) {
    const limits = await loadLimits(db, userId);
    const row = await db.prepare('SELECT COUNT(*) AS n FROM accounts WHERE user_id = ?').get(userId);
    if ((Number(row && row.n) || 0) >= limits.mailboxes) {
      return { error: `Your account can connect up to ${limits.mailboxes} mailboxes. Remove one first.` };
    }
  }
  return { existing };
}

// Google sends the browser back to the public callback; this signed value
// says which Peak Xender account started the connection.
const CONNECT_PURPOSE = 'gmail-connect';
function connectState(userId) {
  return jwt.sign({ uid: userId, p: CONNECT_PURPOSE }, process.env.JWT_SECRET, { expiresIn: '15m' });
}
function readConnectState(state) {
  try {
    const d = jwt.verify(String(state || ''), process.env.JWT_SECRET);
    return d && d.p === CONNECT_PURPOSE && Number.isInteger(d.uid) ? d.uid : null;
  } catch (_) {
    return null;
  }
}

// Cache SMTP transports per account to reuse connections and enable pooling
const transportCache = new Map();
// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ACCOUNTS_CALLBACK_PATH = '/api/accounts/callback';

/**
 * OAuth client for connecting a Gmail sender. With a request, the redirect URI
 * is GOOGLE_REDIRECT_URI or the request's own host, so the consent URL and the
 * callback's code exchange always use the same address.
 */
function getOAuth2Client(req) {
  const redirectUri = req
    ? redirectUriFor(req, ACCOUNTS_CALLBACK_PATH, process.env.GOOGLE_REDIRECT_URI)
    : process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3000' + ACCOUNTS_CALLBACK_PATH;
  return createOAuth2Client(redirectUri);
}

/** A mailbox's password or Google key, unlocked. They are saved encrypted. */
function mailboxSecret(account, column) {
  try {
    return decrypt(account[column]);
  } catch (_) {
    throw new Error(`The saved sign-in for ${account.email} can't be read any more. Connect this mailbox again.`);
  }
}

/**
 * Refresh the access token for an account if it has expired.
 * Returns the (possibly refreshed) access token, ready to use.
 */
async function ensureFreshToken(account) {
  if (!account) throw new Error('No account provided to ensureFreshToken');
  const now = Date.now();
  const expiry = account.token_expiry ? Number(account.token_expiry) : 0;
  const accessToken = mailboxSecret(account, 'access_token');
  const refreshToken = mailboxSecret(account, 'refresh_token');

  // If access_token exists and token_expiry is valid in the future (with 1-min buffer), reuse access_token
  if (accessToken && expiry && now < expiry - 60000) {
    return accessToken;
  }

  // If no refresh_token is saved, fallback to access_token if present
  if (!refreshToken) {
    if (accessToken) return accessToken;
    throw new Error(`Account ${account.email} has no refresh token. Please reconnect this account via Google OAuth.`);
  }

  try {
    const oauth2 = getOAuth2Client();
    oauth2.setCredentials({ refresh_token: refreshToken });

    let tokenResult;
    if (typeof oauth2.refreshAccessToken === 'function') {
      tokenResult = await oauth2.refreshAccessToken();
      tokenResult = tokenResult && tokenResult.credentials ? tokenResult.credentials : tokenResult;
    } else {
      tokenResult = await oauth2.getAccessToken();
    }

    const newAccessToken = typeof tokenResult === 'string'
      ? tokenResult
      : tokenResult?.token || tokenResult?.access_token || accessToken;
    const newExpiry = tokenResult?.res?.data?.expiry_date || tokenResult?.expiry_date || account.token_expiry || (Date.now() + 3600 * 1000);

    if (!newAccessToken) {
      throw new Error(`Unable to refresh access token for account ${account.email}.`);
    }

    const db = await getDb();
    await db.prepare(`
      UPDATE accounts
      SET access_token  = ?,
          token_expiry  = ?
      WHERE id = ?
    `).run(encrypt(newAccessToken), newExpiry, account.id);

    return newAccessToken;
  } catch (err) {
    // Google may be out of reach for a moment. An expired key would only hide why.
    if (accessToken && (!expiry || now < expiry)) return accessToken;
    throw err;
  }
}


/**
 * Create a Nodemailer transport from an SMTP account row. fresh: a connection of
 * its own that gives up soon, for seeing whether the mailbox still works.
 */
function createSmtpTransport(account, { fresh = false } = {}) {
  if (fresh) {
    const { port, secure } = resolveSmtpSecurity(account.smtp_port, account.smtp_secure);
    return nodemailer.createTransport({
      host: account.smtp_host, port, secure, auth: { user: account.smtp_user, pass: mailboxSecret(account, 'smtp_pass') },
      connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 8000,
    });
  }
  // If account object has an id, cache the transport to reuse connections
  try {
    const key = account && account.id ? String(account.id) : null;
    if (key && transportCache.has(key)) return transportCache.get(key);

    const security = resolveSmtpSecurity(account.smtp_port, account.smtp_secure);
    const transport = nodemailer.createTransport({
      host: account.smtp_host,
      port: security.port,
      secure: security.secure, // true = SSL/TLS (465), false = STARTTLS (587)
      auth: {
        user: account.smtp_user,
        pass: mailboxSecret(account, 'smtp_pass'),
      },
      // Give up before the live site's 30 seconds for one run are over
      dnsTimeout: 10000,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      // Enable pooling to avoid reconnect on every send
      pool: true,
      maxConnections: 5,
      maxMessages: 100,
    });

    if (key) transportCache.set(key, transport);
    return transport;
  } catch (err) {
    // Fallback to simple transport if something goes wrong
    const security = resolveSmtpSecurity(account.smtp_port, account.smtp_secure);
    return nodemailer.createTransport({
      host: account.smtp_host,
      port: security.port,
      secure: security.secure,
      auth: { user: account.smtp_user, pass: mailboxSecret(account, 'smtp_pass') },
    });
  }
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

/** List all accounts. */
router.get('/', async (req, res) => {
  try {
    const db = await getDb();
    const accounts = await db.prepare(`
      SELECT id, email, status, daily_sent, daily_limit, last_reset, display_name,
             type, smtp_host, smtp_port, smtp_secure, created_at,
             ramp_enabled, ramp_start, ramp_days, ramp_started_at,
             min_gap_seconds, max_gap_seconds, next_send_at,
             aliases, send_as, reply_to, checked_at, check_problem,
             imap_host, imap_port, imap_user, imap_problem
      FROM accounts
      WHERE user_id = ?
      ORDER BY id
    `).all(ownerId(req));
    res.json(accounts.map((a) => {
      const p = pacingFor(a);
      const gap = gapBounds(a);
      return {
        ...a,
        aliases: a.aliases ? aliasesOf(a) : null, // null: not looked up yet
        send_as: senderOf(a).email,
        receives: receives(a),
        today_limit: p.todayLimit,
        ramp_day: p.rampDay,
        ramp_days: p.rampDays,
        ramping: p.ramping,
        min_gap_seconds: gap.min,
        max_gap_seconds: gap.max,
      };
    }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Generate Google OAuth consent URL. */
router.post('/auth-url', (req, res) => {
  if (!isGoogleConfigured()) {
    return res.status(503).json({ error: NOT_CONFIGURED_MESSAGE });
  }
  try {
    const oauth2 = getOAuth2Client(req);
    const url = oauth2.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      state: connectState(ownerId(req)),
      scope: [
        'https://www.googleapis.com/auth/gmail.send',
        // Read access lets the Inbox page import prospect replies.
        'https://www.googleapis.com/auth/gmail.readonly',
        'https://www.googleapis.com/auth/userinfo.email',
      ],
    });
    res.json({ url });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * The mailbox this same try has already connected, or null. Google's code works
 * once, but phones ask for the page again (reload, reopened tab, weak signal),
 * so a refused code can belong to a try that went well. The first request may
 * still be saving: give it a few seconds.
 */
async function alreadyConnected(userId, state, waitMs = 4000) {
  const { iat } = jwt.decode(String(state));
  const db = await getDb();
  for (const until = Date.now() + waitMs; ;) {
    const last = await db.prepare(`
      SELECT detail, created_at FROM account_events
      WHERE user_id = ? AND type IN ('mailbox.connected', 'mailbox.reconnected') ORDER BY id DESC LIMIT 1
    `).get(userId);
    if (last && parseTime(last.created_at) >= iat * 1000) return last.detail;
    if (Date.now() >= until) return null;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

/** A reason worth showing the person as it is. */
class ConnectError extends Error {}

/** OAuth callback — exchange code for tokens, save account. */
router.get('/callback', async (req, res) => {
  const { code } = req.query;
  // Cancel on Google's page comes back here without a code.
  if (!code) return res.send(gmailResultPage({ result: 'cancelled' }));

  try {
    const userId = readConnectState(req.query.state);
    if (!userId) throw new ConnectError('This took too long, or didn’t start in Peak Xender. Go back and press Connect Gmail again.');
    getDb().catch(() => {}); // wakes the database up while Google answers
    const oauth2 = getOAuth2Client(req);
    let tokens;
    try {
      ({ tokens } = await oauth2.getToken(code));
    } catch (err) {
      if (!/invalid_grant/.test(`${err.message} ${err.response?.data?.error || ''}`)) throw err;
      const email = await alreadyConnected(userId, req.query.state);
      if (email) return res.send(gmailResultPage({ result: 'connected', email }));
      throw new ConnectError('Google’s sign-in link works only once and for a few minutes, and this one can’t be used any more. Go back and press Connect Gmail again.');
    }
    // Google lets people untick each permission and still finish. Without both,
    // emails fail, or follow-ups go to people who already replied.
    const granted = String(tokens.scope || '').split(' ').filter(Boolean);
    if (granted.length && !['gmail.send', 'gmail.readonly'].every((name) => granted.includes(`https://www.googleapis.com/auth/${name}`))) {
      throw new ConnectError('Google didn’t give both permissions. Try again and tick both Gmail boxes: one to send your emails, one to find the replies.');
    }
    oauth2.setCredentials(tokens);

    // Google's answer usually names the address already. It comes straight from
    // Google, so it needs no further check; otherwise ask.
    let email = jwt.decode(tokens.id_token || '')?.email;
    if (!email) ({ data: { email } } = await google.oauth2({ version: 'v2', auth: oauth2 }).userinfo.get());

    const db = await getDb();
    const check = await checkMailboxOwner(db, userId, email);
    if (check.error) throw new ConnectError(check.error);
    const existing = check.existing;

    if (existing) {
      await db.prepare(`
        UPDATE accounts
        SET access_token  = ?,
            refresh_token = COALESCE(?, refresh_token),
            token_expiry  = ?,
            status        = 'active',
            type          = 'oauth',
            check_problem = NULL, check_failures = 0, checked_at = ?
        WHERE id = ? AND user_id = ?
      `).run(encrypt(tokens.access_token), encrypt(tokens.refresh_token), tokens.expiry_date, new Date().toISOString(), existing.id, userId);
    } else {
      await db.prepare(`
        INSERT INTO accounts (email, access_token, refresh_token, token_expiry, type, user_id, checked_at)
        VALUES (?, ?, ?, ?, 'oauth', ?, ?)
      `).run(email, encrypt(tokens.access_token), encrypt(tokens.refresh_token), tokens.expiry_date, userId, new Date().toISOString());
    }
    const { id } = await db.prepare('SELECT id FROM accounts WHERE email = ? AND user_id = ?').get(email, userId);
    await Promise.all([
      adoptGmailSetup(db, id, google.gmail({ version: 'v1', auth: oauth2 }), { isNew: !existing }),
      recordEvent(db, userId, existing ? 'mailbox.reconnected' : 'mailbox.connected', email),
    ]);

    res.send(gmailResultPage({ result: 'connected', email }));
  } catch (err) {
    const logger = require('../logger');
    logger.error({ err: err.message }, 'OAuth callback error');
    
    res.send(gmailResultPage({
      result: 'failed',
      error: err instanceof ConnectError ? err.message : 'Google didn’t finish the connection. Go back and try again.',
    }));
  }
});

/** Connect a custom SMTP account. */
router.post('/smtp', async (req, res) => {
  const { email, smtp_host, smtp_port, smtp_user, smtp_pass, smtp_secure, display_name } = req.body;

  if (!email || !smtp_host || !smtp_user || !smtp_pass) {
    return res.status(400).json({ error: 'Missing required SMTP fields (email, smtp_host, smtp_user, smtp_pass).' });
  }

  try {
    // Verify the connection before saving. The SSL setting follows the port,
    // so a ticked SSL box on port 587 no longer breaks the handshake.
    const security = resolveSmtpSecurity(smtp_port, smtp_secure);
    const host = String(smtp_host).trim();
    const user = String(smtp_user).trim();
    // Gmail shows app passwords in groups of four; the spaces are not part of it.
    const pass = /gmail\.com$|googlemail\.com$/i.test(host) ? String(smtp_pass).replace(/\s+/g, '') : smtp_pass;
    const transport = nodemailer.createTransport({
      host,
      port: security.port,
      secure: security.secure,
      auth: { user, pass },
      connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 8000,
    });

    const db = await getDb();
    const userId = ownerId(req);
    const check = await checkMailboxOwner(db, userId, email);
    if (check.error) return res.status(400).json({ error: check.error });
    const existing = check.existing;
    // Someone who filled in where replies come in keeps that; for the rest we look for it.
    const before = existing && await db.prepare('SELECT * FROM accounts WHERE id = ?').get(existing.id);
    const kept = before && before.imap_host ? { host: before.imap_host, port: before.imap_port } : null;
    const [, incoming] = await Promise.all([
      transport.verify(),
      kept ? tryIncoming(settingsOf({ ...before, smtp_user: user, smtp_pass: pass })).then(() => kept, () => null) : findIncoming(host, { user, pass }),
    ]);

    if (existing) {
      await db.prepare(`
        UPDATE accounts
        SET type = 'smtp', smtp_host = ?, smtp_port = ?, smtp_user = ?, smtp_pass = ?,
            smtp_secure = ?, display_name = COALESCE(?, display_name), status = 'active',
            check_problem = NULL, check_failures = 0, checked_at = ?
        WHERE id = ? AND user_id = ?
      `).run(host, security.port, user, encrypt(pass), security.secure ? 1 : 0, display_name || '', new Date().toISOString(), existing.id, userId);
    } else {
      await db.prepare(`
        INSERT INTO accounts (email, type, smtp_host, smtp_port, smtp_user, smtp_pass, smtp_secure, display_name, user_id, checked_at)
        VALUES (?, 'smtp', ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(email, host, security.port, user, encrypt(pass), security.secure ? 1 : 0, display_name || '', userId, new Date().toISOString());
    }
    transportCache.delete(String(existing ? existing.id : ''));
    const { id } = await db.prepare('SELECT id FROM accounts WHERE LOWER(email) = ? AND user_id = ?').get(String(email).toLowerCase(), userId);
    if (incoming) {
      await db.prepare('UPDATE accounts SET imap_host = ?, imap_port = ?, imap_problem = NULL, imap_failures = 0 WHERE id = ?').run(incoming.host, incoming.port, id);
    } else if (kept) {
      await db.prepare("UPDATE accounts SET imap_problem = 'connection' WHERE id = ?").run(id);
    }
    await recordEvent(db, userId, existing ? 'mailbox.reconnected' : 'mailbox.connected', email);

    res.json({ success: true, id, replies: Boolean(incoming), message: `SMTP account ${email} connected and verified.` });
  } catch (err) {
    res.status(400).json({ error: `SMTP verification failed: ${explainSmtpError(err)}` });
  }
});

/**
 * PUT /:id/incoming — { host, port, user, pass }: where replies come in, for a
 * mailbox that isn't Gmail. Tried before it's saved. Without a name or password
 * it uses the ones for sending; without a host, replies are no longer read.
 */
router.put('/:id/incoming', async (req, res) => {
  try {
    const db = await getDb();
    const account = await db.prepare('SELECT * FROM accounts WHERE id = ? AND user_id = ?').get(req.params.id, ownerId(req));
    if (account.type !== 'smtp') return res.status(400).json({ error: 'Replies to a Gmail mailbox come in by themselves.' });
    const text = (name) => String((req.body && req.body[name]) || '').trim();
    const save = (host, port, user, pass) => db.prepare(`UPDATE accounts SET imap_host = ?, imap_port = ?, imap_user = ?, imap_pass = ?,
      imap_state = NULL, imap_problem = NULL, imap_failures = 0, imap_checked_at = NULL WHERE id = ?`).run(host, port, user, pass, account.id);
    const host = text('host').toLowerCase();
    if (!host) {
      await save(null, null, null, null);
      return res.json({ success: true });
    }
    const port = Number(text('port')) || 993;
    const user = text('user') && text('user') !== account.smtp_user ? text('user') : null;
    // A password we already have is kept, but only for the same server and name.
    const same = host === account.imap_host && user === (account.imap_user || null);
    const pass = req.body.pass ? encrypt(String(req.body.pass)) : same ? account.imap_pass : null;
    try {
      await tryIncoming(settingsOf({ ...account, imap_host: host, imap_port: port, imap_user: user, imap_pass: pass }));
    } catch (err) {
      return res.status(400).json({ error: explainIncoming(err) });
    }
    await save(host, port, user, pass);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Remove a mailbox, and its password or Google keys with it. Its emails stay in
 * the history without a mailbox (Postgres won't delete one they still point
 * to); the worker marks the ones still waiting as failed.
 */
router.delete('/:id', async (req, res) => {
  try {
    const db = await getDb();
    const userId = ownerId(req);
    const acct = await db.prepare('SELECT email FROM accounts WHERE id = ? AND user_id = ?').get(req.params.id, userId);
    await db.transaction(async (tx) => {
      await tx.prepare('UPDATE queue SET account_id = NULL WHERE account_id = ?').run(req.params.id);
      await tx.prepare('DELETE FROM accounts WHERE id = ? AND user_id = ?').run(req.params.id, userId);
    })();
    transportCache.delete(String(req.params.id));
    await recordEvent(db, userId, 'mailbox.removed', acct ? acct.email : '');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Pause an account. */
router.post('/:id/pause', async (req, res) => {
  try {
    const db = await getDb();
    await db.prepare("UPDATE accounts SET status = 'paused' WHERE id = ? AND user_id = ?").run(req.params.id, ownerId(req));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Resume an account. Free from now on, so what waited for it isn't reported as overdue. */
router.post('/:id/resume', async (req, res) => {
  try {
    const db = await getDb();
    const now = new Date().toISOString();
    await db.prepare(`
      UPDATE accounts SET status = 'active', next_send_at = CASE WHEN next_send_at > ? THEN next_send_at ELSE ? END
      WHERE id = ? AND user_id = ?
    `).run(now, now, req.params.id, ownerId(req));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Reset daily sent count. */
router.post('/:id/reset', async (req, res) => {
  try {
    const db = await getDb();
    await db.prepare("UPDATE accounts SET daily_sent = 0, last_reset = datetime('now') WHERE id = ? AND user_id = ?").run(req.params.id, ownerId(req));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Update a mailbox's sending pace: daily limit, ramp-up and gaps between sends. */
router.put('/:id/pacing', async (req, res) => {
  const { values, error } = validatePacing(req.body);
  if (error) return res.status(400).json({ error });
  const keys = Object.keys(values);
  if (!keys.length) return res.status(400).json({ error: 'Nothing to update.' });
  try {
    const db = await getDb();
    const account = await db.prepare('SELECT * FROM accounts WHERE id = ? AND user_id = ?').get(req.params.id, ownerId(req));
    if (!account) return res.status(404).json({ error: 'Account not found.' });
    const merged = { ...account, ...values };
    if (Number(merged.min_gap_seconds) > Number(merged.max_gap_seconds)) {
      return res.status(400).json({ error: 'The shortest gap cannot be longer than the longest gap.' });
    }
    await db.prepare(`UPDATE accounts SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ? AND user_id = ?`)
      .run(...keys.map((k) => values[k]), req.params.id, ownerId(req));
    const p = pacingFor(merged);
    res.json({ success: true, today_limit: p.todayLimit, ramp_day: p.rampDay, ramp_days: p.rampDays, ramping: p.ramping });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Update display name. */
router.put('/:id/display-name', async (req, res) => {
  const { display_name } = req.body;
  try {
    const db = await getDb();
    await db.prepare("UPDATE accounts SET display_name = ? WHERE id = ? AND user_id = ?").run(String(display_name || '').slice(0, 120), req.params.id, ownerId(req));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** See whether it still works, now. */
router.post('/:id/check', async (req, res) => {
  try {
    const db = await getDb();
    const account = await db.prepare('SELECT * FROM accounts WHERE id = ? AND user_id = ?').get(req.params.id, ownerId(req));
    const { checked_at, problem, failures } = await checkMailbox(db, account);
    // Someone is waiting for the answer, so one failed connection is worth saying.
    res.json({ checked_at, problem: problem || (failures ? 'connection' : null) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** The addresses Gmail lets this mailbox send from. */
router.post('/:id/addresses/refresh', async (req, res) => {
  try {
    const db = await getDb();
    const account = await db.prepare('SELECT * FROM accounts WHERE id = ? AND user_id = ?').get(req.params.id, ownerId(req));
    if (account.type === 'smtp') return res.json({ aliases: [] });
    res.json({ aliases: await refreshAliases(db, account) });
  } catch (err) {
    res.status(502).json({ error: `Gmail didn’t list the addresses. ${explainSmtpError(err)}` });
  }
});

/** Which of its addresses it sends from, and where answers go. Both only ever to addresses of your own. */
router.put('/:id/addresses', async (req, res) => {
  try {
    const db = await getDb();
    const userId = ownerId(req);
    const boxes = await db.prepare('SELECT * FROM accounts WHERE user_id = ?').all(userId);
    const account = boxes.find((a) => Number(a.id) === Number(req.params.id));
    const wanted = (key) => String((req.body && req.body[key]) || '').trim().toLowerCase();
    const sendAs = wanted('send_as');
    const replyTo = wanted('reply_to');
    if (sendAs && !ownsAddress(account, sendAs)) return res.status(400).json({ error: 'Gmail hasn’t verified that address for this mailbox. Add it in Gmail under “Send mail as” first.' });
    if (replyTo && !boxes.some((a) => ownsAddress(a, replyTo))) return res.status(400).json({ error: 'Answers can only go to one of your own mailboxes or its addresses.' });
    await db.prepare("UPDATE accounts SET send_as = ?, reply_to = ?, check_problem = CASE WHEN check_problem = 'alias' THEN NULL ELSE check_problem END WHERE id = ? AND user_id = ?")
      .run(sendAs || null, replyTo || null, account.id, userId);
    res.json({ success: true, send_as: sendAs || account.email, reply_to: replyTo || null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Send a test email from a specific account (supports both OAuth and SMTP). */
router.post('/:id/test', async (req, res) => {
  const { to } = req.body;
  if (!to) return res.status(400).json({ error: 'Missing "to" field.' });

  try {
    const db = await getDb();
    const account = await db.prepare('SELECT * FROM accounts WHERE id = ? AND user_id = ?').get(req.params.id, ownerId(req));
    if (!account) return res.status(404).json({ error: 'Account not found.' });

    await sendViaAccount(account, { to, subject: 'Peak Xender Test', html: '<p>This is a test email from Peak Xender.</p>' });

    res.json({ success: true, message: `Test email sent to ${to}` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Send a direct email immediately (bypassing campaign batch queue). */
router.post('/send-direct', async (req, res) => {
  const { account_id, to, subject, html_body, text_body } = req.body;
  if (!to || (!html_body && !text_body)) {
    return res.status(400).json({ error: 'Missing required fields: to and body.' });
  }

  try {
    const db = await getDb();
    const userId = ownerId(req);
    let account;
    if (account_id) {
      account = await db.prepare("SELECT * FROM accounts WHERE id = ? AND user_id = ? AND status = 'active'").get(account_id, userId);
    } else {
      account = await db.prepare("SELECT * FROM accounts WHERE user_id = ? AND status = 'active' ORDER BY id ASC LIMIT 1").get(userId);
    }

    if (!account) {
      return res.status(400).json({ error: 'No active sender accounts found. Please connect an account first.' });
    }

    const emailSubject = subject || 'Direct Outreach';
    const emailBody = html_body || `<p>${(text_body || '').replace(/\n/g, '<br/>')}</p>`;
    await sendViaAccount(account, { to, subject: emailSubject, html: emailBody });

    // Update account daily count & write to logs table
    await db.prepare('UPDATE accounts SET daily_sent = daily_sent + 1 WHERE id = ?').run(account.id);
    await db.prepare(`
      INSERT INTO logs (account_id, recipient_email, status, message, user_id)
      VALUES (?, ?, 'sent', ?, ?)
    `).run(account.id, to, `Direct email sent to ${to}`, userId);

    res.json({ success: true, message: `Email sent immediately to ${to} via ${account.email}.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Send one email from an account, over SMTP or the Gmail API.
 * headers: extra headers such as In-Reply-To / References.
 * threadId: Gmail thread to file the message in (Gmail API only).
 * address: one of the mailbox's own addresses to send this one from.
 */
async function sendViaAccount(account, { to, subject, html: body, headers: extra = {}, threadId, address } = {}) {
  const html = withFonts(body);
  const { from, replyTo } = senderOf(account, address);
  const headers = { ...(replyTo && { 'Reply-To': replyTo }), ...extra };
  if (account.type === 'smtp') {
    const transport = createSmtpTransport(account);
    await transport.sendMail({ from, to, subject, html, text: htmlToText(html), headers });
    return;
  }
  const accessToken = await ensureFreshToken(account);
  const oauth2 = getOAuth2Client();
  oauth2.setCredentials({ access_token: accessToken });
  const gmail = google.gmail({ version: 'v1', auth: oauth2 });
  const raw = makeRawEmail(from, to, subject, html, headers);
  const requestBody = threadId ? { raw, threadId } : { raw };
  await gmail.users.messages.send({ userId: 'me', requestBody });
}

/** base64 in lines of 76 characters, as mail requires. */
const mimeBase64 = (text) => Buffer.from(text, 'utf-8').toString('base64').replace(/.{76}(?=.)/g, '$&\r\n');

/** Build a base64url-encoded message: the HTML, its plain-text version, and any extra headers. */
function makeRawEmail(from, to, subject, html, extraHeaders = {}, text = htmlToText(html)) {
  const cleanSubject = /[^\x00-\x7F]/.test(subject || '')
    ? `=?UTF-8?B?${Buffer.from(subject || '', 'utf-8').toString('base64')}?=`
    : (subject || '');

  const boundary = `peakx-${crypto.randomUUID()}`;
  const headerLines = [
    `From: ${from.replace(/^"([^"]*)"/, (quoted, name) => (/[^\x00-\x7F]/.test(name) ? `=?UTF-8?B?${Buffer.from(name, 'utf-8').toString('base64')}?=` : quoted))}`,
    `To: ${to}`,
    `Subject: ${cleanSubject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];

  // Append any extra headers (e.g., List-Unsubscribe)
  for (const [key, value] of Object.entries(extraHeaders)) {
    if (value) {
      headerLines.push(`${key}: ${value}`);
    }
  }

  // The last version is the one mail apps prefer.
  const parts = [['text/plain', text], ['text/html', html]].flatMap(([type, content]) => [
    `--${boundary}`, `Content-Type: ${type}; charset=utf-8`, 'Content-Transfer-Encoding: base64', '', mimeBase64(content || ''),
  ]);
  const msg = [...headerLines, '', ...parts, `--${boundary}--`, ''].join('\r\n');
  return Buffer.from(msg, 'utf-8').toString('base64url');
}

// Export the helper for the scheduler
router.ensureFreshToken = ensureFreshToken;
router.makeRawEmail = makeRawEmail;
router.getOAuth2Client = getOAuth2Client;
router.createSmtpTransport = createSmtpTransport;
router.sendViaAccount = sendViaAccount;

module.exports = router;
