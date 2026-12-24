/**
 * routes/accounts.js — Gmail account management + OAuth2 flow.
 *
 * Endpoints:
 *   GET    /api/accounts           → List all connected accounts
 *   POST   /api/accounts/auth-url  → Get Google OAuth consent URL
 *   GET    /api/accounts/callback  → Handle OAuth callback
 *   DELETE /api/accounts/:id       → Remove an account
 *   POST   /api/accounts/:id/test  → Send a test email
 */

const express = require('express');
const router = express.Router();
const { google } = require('../lib/google');
const nodemailer = require('nodemailer');
const crypto = require('crypto');
const { getDb } = require('../db');
const { pacingFor, gapBounds, validatePacing } = require('../lib/sendPacing');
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

// Every /:id route below works only on a mailbox the signed-in user owns.
router.param('id', requireOwned('accounts', { notFound: 'Account not found.' }));

/** Escape text for the HTML pages the Gmail callback shows. */
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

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
    if (accessToken) {
      return accessToken;
    }
    throw err;
  }
}


/**
 * Create a Nodemailer transport from an SMTP account row.
 */
function createSmtpTransport(account) {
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
             min_gap_seconds, max_gap_seconds, next_send_at
      FROM accounts
      WHERE user_id = ?
      ORDER BY id
    `).all(ownerId(req));
    res.json(accounts.map((a) => {
      const p = pacingFor(a);
      const gap = gapBounds(a);
      return {
        ...a,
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

/** OAuth callback — exchange code for tokens, save account. */
router.get('/callback', async (req, res) => {
  const { code } = req.query;
  if (!code) return res.status(400).json({ error: 'No code provided.' });

  try {
    const userId = readConnectState(req.query.state);
    if (!userId) throw new Error('This connection link expired or did not start from Peak Xender. Start again from Sender Accounts.');
    const oauth2 = getOAuth2Client(req);
    const { tokens } = await oauth2.getToken(code);
    oauth2.setCredentials(tokens);

    // Fetch the email address
    const oauth2Api = google.oauth2({ version: 'v2', auth: oauth2 });
    const { data } = await oauth2Api.userinfo.get();
    const email = data.email;

    const db = await getDb();
    const check = await checkMailboxOwner(db, userId, email);
    if (check.error) throw new Error(check.error);
    const existing = check.existing;

    if (existing) {
      await db.prepare(`
        UPDATE accounts
        SET access_token  = ?,
            refresh_token = COALESCE(?, refresh_token),
            token_expiry  = ?,
            status        = 'active',
            type          = 'oauth'
        WHERE id = ? AND user_id = ?
      `).run(encrypt(tokens.access_token), encrypt(tokens.refresh_token), tokens.expiry_date, existing.id, userId);
    } else {
      await db.prepare(`
        INSERT INTO accounts (email, access_token, refresh_token, token_expiry, type, user_id)
        VALUES (?, ?, ?, ?, 'oauth', ?)
      `).run(email, encrypt(tokens.access_token), encrypt(tokens.refresh_token), tokens.expiry_date, userId);
    }
    await recordEvent(db, userId, existing ? 'mailbox.reconnected' : 'mailbox.connected', email);

    // Return a beautiful self-closing HTML success page
    res.send(`
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Account Connected | Peak Xender</title>
        <style>
          body {
            background: radial-gradient(circle at center, #0f172a, #020617);
            color: #f8fafc;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
            display: flex;
            align-items: center;
            justify-content: center;
            min-height: 100vh;
            margin: 0;
            overflow: hidden;
          }
          .card {
            background: rgba(15, 23, 42, 0.6);
            backdrop-filter: blur(12px);
            border: 1px solid rgba(99, 102, 241, 0.2);
            border-radius: 24px;
            padding: 40px;
            text-align: center;
            max-width: 400px;
            width: 90%;
            box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
            position: relative;
          }
          .card::before {
            content: '';
            position: absolute;
            top: -2px; left: -2px; right: -2px; bottom: -2px;
            background: linear-gradient(135deg, #6366f1, #a855f7, #ec4899);
            border-radius: 26px;
            z-index: -1;
            opacity: 0.15;
          }
          .icon-container {
            width: 72px;
            height: 72px;
            border-radius: 20px;
            background: rgba(16, 185, 129, 0.1);
            border: 1px solid rgba(16, 185, 129, 0.2);
            display: flex;
            align-items: center;
            justify-content: center;
            margin: 0 auto 24px;
            color: #10b981;
          }
          h2 {
            font-size: 22px;
            font-weight: 800;
            margin: 0 0 12px;
            background: linear-gradient(to right, #ffffff, #cbd5e1);
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
          }
          p {
            color: #94a3b8;
            font-size: 14px;
            line-height: 1.6;
            margin: 0 0 24px;
          }
          .email {
            font-family: monospace;
            color: #818cf8;
            background: rgba(129, 140, 248, 0.1);
            padding: 4px 10px;
            border-radius: 8px;
            border: 1px solid rgba(129, 140, 248, 0.2);
          }
          .countdown {
            font-size: 12px;
            color: #64748b;
          }
          .btn {
            background: linear-gradient(to right, #4f46e5, #7c3aed);
            color: white;
            border: none;
            border-radius: 12px;
            padding: 12px 24px;
            font-weight: 600;
            font-size: 14px;
            cursor: pointer;
            box-shadow: 0 10px 15px -3px rgba(79, 70, 229, 0.3);
            transition: all 0.2s;
          }
          .btn:hover {
            transform: translateY(-1px);
            box-shadow: 0 12px 20px -3px rgba(79, 70, 229, 0.4);
          }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="icon-container">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
              <polyline points="22 4 12 14.01 9 11.01"></polyline>
            </svg>
          </div>
          <h2>Connection Successful</h2>
          <p>The Gmail account <span class="email">${escapeHtml(email)}</span> has been connected to Peak Xender.</p>
          <button class="btn" onclick="window.close()">Close Window</button>
          <div class="countdown" style="margin-top: 20px;">Closing automatically in <span id="secs">4</span>s...</div>
        </div>
        <script>
          var hasOpener = false;
          try {
            if (window.opener && !window.opener.closed) {
              window.opener.postMessage({ type: 'GOOGLE_AUTH_SUCCESS', email: ${safeJson(email)} }, ${safeJson(process.env.FRONTEND_ORIGIN || '')} || window.location.origin);
              hasOpener = true;
            }
          } catch (e) {}

          var secs = 4;
          var interval = setInterval(function () {
            secs--;
            document.getElementById('secs').textContent = secs;
            if (secs <= 0) {
              clearInterval(interval);
              // Opened in the same window (no pop-up): go back to the app instead.
              if (hasOpener) window.close(); else window.location.replace('/accounts');
            }
          }, 1000);
        </script>
      </body>
      </html>
    `);
  } catch (err) {
    const logger = require('../logger');
    logger.error({ err: err.message }, 'OAuth callback error');
    
    // Return a beautiful self-closing HTML error page
    res.send(`
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Connection Failed | Peak Xender</title>
        <style>
          body {
            background: radial-gradient(circle at center, #0f172a, #020617);
            color: #f8fafc;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
            display: flex;
            align-items: center;
            justify-content: center;
            min-height: 100vh;
            margin: 0;
            overflow: hidden;
          }
          .card {
            background: rgba(15, 23, 42, 0.6);
            backdrop-filter: blur(12px);
            border: 1px solid rgba(239, 68, 68, 0.2);
            border-radius: 24px;
            padding: 40px;
            text-align: center;
            max-width: 400px;
            width: 90%;
            box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
            position: relative;
          }
          .card::before {
            content: '';
            position: absolute;
            top: -2px; left: -2px; right: -2px; bottom: -2px;
            background: linear-gradient(135deg, #ef4444, #f97316);
            border-radius: 26px;
            z-index: -1;
            opacity: 0.15;
          }
          .icon-container {
            width: 72px;
            height: 72px;
            border-radius: 20px;
            background: rgba(239, 68, 68, 0.1);
            border: 1px solid rgba(239, 68, 68, 0.2);
            display: flex;
            align-items: center;
            justify-content: center;
            margin: 0 auto 24px;
            color: #ef4444;
          }
          h2 {
            font-size: 22px;
            font-weight: 800;
            margin: 0 0 12px;
            background: linear-gradient(to right, #ffffff, #cbd5e1);
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
          }
          p {
            color: #94a3b8;
            font-size: 14px;
            line-height: 1.6;
            margin: 0 0 24px;
          }
          .error-msg {
            font-family: monospace;
            color: #f87171;
            background: rgba(239, 68, 68, 0.05);
            padding: 10px;
            border-radius: 8px;
            border: 1px solid rgba(239, 68, 68, 0.1);
            word-break: break-all;
            max-height: 120px;
            overflow-y: auto;
          }
          .btn {
            background: #334155;
            color: white;
            border: none;
            border-radius: 12px;
            padding: 12px 24px;
            font-weight: 600;
            font-size: 14px;
            cursor: pointer;
            transition: all 0.2s;
          }
          .btn:hover {
            background: #475569;
          }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="icon-container">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="12" y1="8" x2="12" y2="12"></line>
              <line x1="12" y1="16" x2="12.01" y2="16"></line>
            </svg>
          </div>
          <h2>Connection Failed</h2>
          <p>We could not link your Gmail account at this time.</p>
          <p class="error-msg">${escapeHtml(err.message)}</p>
          <button class="btn" onclick="window.close()">Close Window</button>
        </div>
        <script>
          try {
            if (window.opener && !window.opener.closed) {
              window.opener.postMessage({ type: 'GOOGLE_AUTH_ERROR', error: ${safeJson(String(err.message || 'OAuth authorization failed.'))} }, ${safeJson(process.env.FRONTEND_ORIGIN || '')} || window.location.origin);
            }
          } catch (e) {}
        </script>
      </body>
      </html>
    `);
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
    });

    await transport.verify();

    const db = await getDb();
    const userId = ownerId(req);
    const check = await checkMailboxOwner(db, userId, email);
    if (check.error) return res.status(400).json({ error: check.error });
    const existing = check.existing;

    if (existing) {
      await db.prepare(`
        UPDATE accounts
        SET type = 'smtp', smtp_host = ?, smtp_port = ?, smtp_user = ?, smtp_pass = ?,
            smtp_secure = ?, display_name = COALESCE(?, display_name), status = 'active'
        WHERE id = ? AND user_id = ?
      `).run(host, security.port, user, encrypt(pass), security.secure ? 1 : 0, display_name || '', existing.id, userId);
    } else {
      await db.prepare(`
        INSERT INTO accounts (email, type, smtp_host, smtp_port, smtp_user, smtp_pass, smtp_secure, display_name, user_id)
        VALUES (?, 'smtp', ?, ?, ?, ?, ?, ?, ?)
      `).run(email, host, security.port, user, encrypt(pass), security.secure ? 1 : 0, display_name || '', userId);
    }
    transportCache.delete(String(existing ? existing.id : ''));
    await recordEvent(db, userId, existing ? 'mailbox.reconnected' : 'mailbox.connected', email);

    res.json({ success: true, message: `SMTP account ${email} connected and verified.` });
  } catch (err) {
    res.status(400).json({ error: `SMTP verification failed: ${explainSmtpError(err)}` });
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

/** Send a test email from a specific account (supports both OAuth and SMTP). */
router.post('/:id/test', async (req, res) => {
  const { to } = req.body;
  if (!to) return res.status(400).json({ error: 'Missing "to" field.' });

  try {
    const db = await getDb();
    const account = await db.prepare('SELECT * FROM accounts WHERE id = ? AND user_id = ?').get(req.params.id, ownerId(req));
    if (!account) return res.status(404).json({ error: 'Account not found.' });

    if (account.type === 'smtp') {
      // Send via Nodemailer SMTP
      const transport = createSmtpTransport(account);
      await transport.sendMail({
        from: account.display_name
          ? `"${account.display_name}" <${account.email}>`
          : account.email,
        to,
        subject: 'Peak Xender Test',
        html: '<p>This is a test email from Peak Xender via your custom SMTP server.</p>',
      });
    } else {
      // Send via Gmail API (OAuth)
      const accessToken = await ensureFreshToken(account);
      const oauth2 = getOAuth2Client();
      oauth2.setCredentials({ access_token: accessToken });

      const gmail = google.gmail({ version: 'v1', auth: oauth2 });
      const raw = makeRawEmail(account.email, to, 'Peak Xender Test', 'This is a test email from Peak Xender.');
      await gmail.users.messages.send({ userId: 'me', requestBody: { raw } });
    }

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

/** JSON for embedding inside an inline <script>: no </script> break-outs. */
function safeJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

/** "Name" <email> when the account has a display name. */
function formatFrom(account) {
  const name = String(account.display_name || '').replace(/["\r\n]/g, '').trim();
  return name ? `"${name}" <${account.email}>` : account.email;
}

/**
 * Send one email from an account, over SMTP or the Gmail API.
 * headers: extra headers such as In-Reply-To / References.
 * threadId: Gmail thread to file the message in (Gmail API only).
 */
async function sendViaAccount(account, { to, subject, html, headers = {}, threadId } = {}) {
  const from = formatFrom(account);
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
    `From: ${from}`,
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
