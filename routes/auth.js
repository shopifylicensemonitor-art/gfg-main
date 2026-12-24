/**
 * routes/auth.js — Google OAuth login + JWT session management.
 *
 * Solo accounts: anyone with a verified Google address signs in and gets a
 * private account (SIGNUP_MODE=closed stops new sign-ups). ADMIN_EMAIL lists
 * the platform admins.
 *
 * Endpoints:
 *   GET  /api/auth/google-url  → Google consent URL (sets a one-time login cookie)
 *   GET  /api/auth/callback    → Exchange the code, create the account if new, start a session
 *   GET  /api/auth/me          → The signed-in user
 *   POST /api/auth/profile     → Update name and photo
 *   GET  /api/auth/settings    → Your settings (plus platform settings for admins)
 *   POST /api/auth/settings    → Save them
 *   POST /api/auth/logout      → Sign out this device (revokes the session)
 */

const express = require('express');
const { isSchedulerEnabled } = require('../lib/schedulerFlag');
const crypto = require('crypto');
const router = express.Router();
const { google } = require('../lib/google');
const { getDb } = require('../db');
const logger = require('../logger');
const {
  isGoogleConfigured,
  NOT_CONFIGURED_MESSAGE,
  redirectUriFor,
  createOAuth2Client,
} = require('../lib/googleOAuth');

const { checkSignIn, isAdminEmail } = require('../lib/adminAccess');
const { startSession, revokeSession } = require('../lib/sessions');
const { requireAuth, adminEmails } = require('../middleware/session');
const { recordEvent } = require('../lib/events');

function getLoginOAuth2Client(req) {
  // Login callback is a DIFFERENT redirect URI from the accounts one
  return createOAuth2Client(
    redirectUriFor(req, '/api/auth/callback', process.env.GOOGLE_LOGIN_REDIRECT_URI)
  );
}

function loginErrorRedirect(res, code) {
  const frontendUrl = process.env.FRONTEND_ORIGIN || '';
  return res.redirect(frontendUrl + '/login?auth_error=' + encodeURIComponent(code));
}

// A one-time value in a cookie and in Google's `state`: the callback only
// signs in the browser that started the sign-in, so nobody can slip their
// own account into someone else's browser.
const LOGIN_COOKIE = 'px_login_state';

function readCookie(req, name) {
  const raw = String(req.headers.cookie || '');
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return '';
}

function loginCookie(value, maxAgeSeconds) {
  const secure = process.env.NODE_ENV === 'production' || /^https:/i.test(process.env.FRONTEND_ORIGIN || '');
  return `${LOGIN_COOKIE}=${encodeURIComponent(value)}; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
}

function loginUrl(req, state) {
  return getLoginOAuth2Client(req).generateAuthUrl({
    access_type: 'online',
    prompt: 'select_account',
    state,
    scope: [
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/userinfo.profile',
    ],
  });
}

/**
 * Start Google sign-in: the browser opens this address itself, gets the
 * one-time cookie from this server, and is sent on to Google. (A cookie set
 * on a fetch from the app or another site would not stick.)
 */
router.get('/google-start', (req, res) => {
  if (!isGoogleConfigured()) return loginErrorRedirect(res, 'not_configured');
  try {
    const state = crypto.randomBytes(24).toString('base64url');
    res.setHeader('Set-Cookie', loginCookie(state, 600));
    res.redirect(loginUrl(req, state));
  } catch (err) {
    logger.error({ err }, 'Could not start Google sign-in');
    loginErrorRedirect(res, 'failed');
  }
});

/** Google consent URL as JSON (same-site callers only; the cookie must stick). */
router.get('/google-url', async (req, res) => {
  if (!isGoogleConfigured()) {
    return res.status(503).json({ error: NOT_CONFIGURED_MESSAGE });
  }
  try {
    const state = crypto.randomBytes(24).toString('base64url');
    res.setHeader('Set-Cookie', loginCookie(state, 600));
    res.json({ url: loginUrl(req, state) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** OAuth callback: check the one-time state, find or create the account, start a session. */
router.get('/callback', async (req, res) => {
  const { code, state } = req.query;
  if (req.query.error) return loginErrorRedirect(res, 'cancelled');
  if (!code) return loginErrorRedirect(res, 'failed');

  const expected = readCookie(req, LOGIN_COOKIE);
  res.setHeader('Set-Cookie', loginCookie('', 0));
  if (!expected || !state || expected.length !== String(state).length
      || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(String(state)))) {
    logger.warn('Google sign-in refused: state did not match this browser');
    return loginErrorRedirect(res, 'expired');
  }

  try {
    const oauth2 = getLoginOAuth2Client(req);
    const { tokens } = await oauth2.getToken(code);
    oauth2.setCredentials(tokens);

    const oauth2Api = google.oauth2({ version: 'v2', auth: oauth2 });
    const { data } = await oauth2Api.userinfo.get();
    const email = String(data.email || '').trim().toLowerCase();
    if (!email) return loginErrorRedirect(res, 'failed');
    const name = data.name || email.split('@')[0];
    const picture = data.picture || '';

    const db = await getDb();
    const admins = await adminEmails(db);
    const existing = await db.prepare('SELECT id, status FROM users WHERE LOWER(email) = ?').get(email);
    const access = checkSignIn(email, data.verified_email, { adminValue: admins, existingUser: existing });
    if (access !== 'ok') {
      logger.warn({ access }, 'Google sign-in refused');
      return loginErrorRedirect(res, access);
    }

    const role = isAdminEmail(email, admins) ? 'admin' : 'user';
    if (existing) {
      await db.prepare("UPDATE users SET name = ?, picture = ?, role = ?, last_login = datetime('now') WHERE id = ?")
        .run(name, picture, role, existing.id);
    } else {
      await db.prepare('INSERT INTO users (email, name, picture, role) VALUES (?, ?, ?, ?)')
        .run(email, name, picture, role);
    }
    const user = await db.prepare('SELECT id, email FROM users WHERE LOWER(email) = ?').get(email);
    if (!existing) await recordEvent(db, user.id, 'account.created', 'Signed up with Google');
    await recordEvent(db, user.id, 'signin', String(req.headers['user-agent'] || '').slice(0, 120));

    const { token } = await startSession(db, user, req);
    const frontendUrl = process.env.FRONTEND_ORIGIN || '';
    res.redirect(frontendUrl + `/dashboard?token=${encodeURIComponent(token)}`);
  } catch (err) {
    logger.error({ err }, 'Auth callback error');
    return loginErrorRedirect(res, 'failed');
  }
});

/** The signed-in user. */
router.get('/me', requireAuth, async (req, res) => {
  const { id, email, name, picture, role, isAdmin } = req.user;
  res.json({ id, email, name, picture, role, is_admin: isAdmin });
});

/** Update your own name and photo. */
router.post('/profile', requireAuth, async (req, res) => {
  try {
    const { name, picture } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'Name is required.' });
    }
    const photo = String(picture || '').trim();
    if (photo && !/^https:\/\//i.test(photo)) {
      return res.status(400).json({ error: 'The photo must be an https:// link.' });
    }
    const db = await getDb();
    await db.prepare('UPDATE users SET name = ?, picture = ? WHERE id = ?')
      .run(String(name).trim().slice(0, 120), photo.slice(0, 500), req.user.id);
    res.json({ success: true, message: 'Profile updated successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Settings that belong to each account, and ones only platform admins set.
// Per-account settings (Settings → General and Sending).
const USER_KEYS = ['DAILY_LIMIT_DEFAULT', 'COMPANY_NAME', 'TIME_ZONE'];
const USER_KEY_CHECKS = {
  DAILY_LIMIT_DEFAULT: (v) => /^\d{1,6}$/.test(v) && Number(v) >= 1,
  COMPANY_NAME: (v) => v.length <= 80,
  TIME_ZONE: (v) => v === '' || isTimeZone(v),
};
function isTimeZone(tz) {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch (_) { return false; }
}
const PLATFORM_KEYS = ['ADMIN_EMAIL', 'TRACKING_BASE_URL', 'SCHEDULER_BATCH_SIZE'];

router.get('/settings', requireAuth, async (req, res) => {
  try {
    const db = await getDb();
    const mine = await db.prepare('SELECT key, value FROM user_settings WHERE user_id = ?').all(req.user.id);
    const userMap = Object.fromEntries(mine.map((r) => [r.key, r.value]));
    const settings = {
      DAILY_LIMIT_DEFAULT: userMap.DAILY_LIMIT_DEFAULT || '450',
      COMPANY_NAME: userMap.COMPANY_NAME || '',
      TIME_ZONE: userMap.TIME_ZONE || '',
      SCHEDULER_ENABLED: isSchedulerEnabled() ? 'true' : 'false',
      GOOGLE_OAUTH_CONFIGURED: isGoogleConfigured() ? 'true' : 'false',
      IS_ADMIN: req.user.isAdmin ? 'true' : 'false',
    };
    if (req.user.isAdmin) {
      const rows = await db.prepare('SELECT key, value FROM settings').all();
      const platform = Object.fromEntries(rows.map((r) => [r.key, r.value]));
      settings.ADMIN_EMAIL = process.env.ADMIN_EMAIL || platform.ADMIN_EMAIL || '';
      settings.ADMIN_EMAIL_FROM_ENV = process.env.ADMIN_EMAIL ? 'true' : 'false';
      settings.TRACKING_BASE_URL = platform.TRACKING_BASE_URL || process.env.TRACKING_BASE_URL || 'http://localhost:3000';
      settings.SCHEDULER_BATCH_SIZE = platform.SCHEDULER_BATCH_SIZE || process.env.SCHEDULER_BATCH_SIZE || '10';
    }
    res.json(settings);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/settings', requireAuth, async (req, res) => {
  try {
    const input = req.body || {};
    const platformChanges = PLATFORM_KEYS.filter((k) => input[k] !== undefined);
    if (platformChanges.length && !req.user.isAdmin) {
      return res.status(403).json({ error: 'Only platform admins can change these settings.' });
    }
    for (const key of USER_KEYS) {
      if (input[key] === undefined) continue;
      if (!USER_KEY_CHECKS[key](String(input[key]).trim())) {
        return res.status(400).json({ error: `That ${key === 'TIME_ZONE' ? 'time zone' : key === 'COMPANY_NAME' ? 'company name' : 'daily limit'} isn't valid.` });
      }
    }
    const db = await getDb();
    for (const key of USER_KEYS) {
      if (input[key] === undefined) continue;
      await db.prepare(`INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)
        ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value`).run(req.user.id, key, String(input[key]).trim());
    }
    for (const key of platformChanges) {
      await db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?)
        ON CONFLICT (key) DO UPDATE SET value = excluded.value`).run(key, String(input[key]));
    }
    await recordEvent(db, req.user.id, 'settings.changed', [...USER_KEYS.filter((k) => input[k] !== undefined), ...platformChanges].join(', '));
    res.json({ success: true, message: 'Settings updated successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Sign out this device: the token stops working at once. */
router.post('/logout', requireAuth, async (req, res) => {
  try {
    const db = await getDb();
    await revokeSession(db, req.user.id, req.user.sid);
    res.json({ success: true, message: 'Signed out.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
