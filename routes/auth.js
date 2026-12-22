/**
 * routes/auth.js — Google OAuth login + JWT session management.
 *
 * Endpoints:
 *   GET  /api/auth/google-url  → Generate Google OAuth consent URL for login
 *   GET  /api/auth/callback    → Exchange code for tokens, issue JWT
 *   GET  /api/auth/me          → Return current user info from JWT
 *   POST /api/auth/logout      → Clear session (client-side)
 */

const express = require('express');
const { isSchedulerEnabled } = require('../lib/schedulerFlag');
const router = express.Router();
const jwt = require('jsonwebtoken');
const { google } = require('googleapis');
const { getDb } = require('../db');
const logger = require('../logger');
const {
  isGoogleConfigured,
  NOT_CONFIGURED_MESSAGE,
  redirectUriFor,
  createOAuth2Client,
} = require('../lib/googleOAuth');

const JWT_SECRET = process.env.JWT_SECRET || null;
const JWT_EXPIRY = '7d';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || '';
const { parseAllowed, checkSignIn, NO_ADMIN_MESSAGE } = require('../lib/adminAccess');

function getJwtSecret() {
  if (!JWT_SECRET) {
    throw new Error('JWT_SECRET must be configured to issue and verify JWTs.');
  }
  return JWT_SECRET;
}

function getLoginOAuth2Client(req) {
  // Login callback is a DIFFERENT redirect URI from the accounts one
  return createOAuth2Client(
    redirectUriFor(req, '/api/auth/callback', process.env.GOOGLE_LOGIN_REDIRECT_URI)
  );
}

/** Verify the Bearer JWT. Returns the decoded payload, or sends 401 and returns null. */
function verifyRequest(req, res) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'No token provided.' });
    return null;
  }
  try {
    return jwt.verify(authHeader.split(' ')[1], getJwtSecret());
  } catch {
    res.status(401).json({ error: 'Invalid or expired token.' });
    return null;
  }
}

/** Admin email(s) allowed to sign in: env wins, then the saved setting. Empty = nobody (see lib/adminAccess). */
async function getAdminEmail() {
  if (ADMIN_EMAIL) return ADMIN_EMAIL;
  try {
    const db = await getDb();
    const row = await db.prepare("SELECT value FROM settings WHERE key = 'ADMIN_EMAIL'").get();
    return (row && row.value) || '';
  } catch {
    return '';
  }
}

function loginErrorRedirect(res, code) {
  const frontendUrl = process.env.FRONTEND_ORIGIN || '';
  return res.redirect(frontendUrl + '/login?auth_error=' + encodeURIComponent(code));
}

/** Generate Google OAuth consent URL for admin login. */
router.get('/google-url', async (req, res) => {
  if (!isGoogleConfigured()) {
    return res.status(503).json({ error: NOT_CONFIGURED_MESSAGE });
  }
  // Say so before sending anyone to Google when nobody is allowed in.
  if (parseAllowed(await getAdminEmail()).size === 0) {
    return res.status(503).json({ error: NO_ADMIN_MESSAGE });
  }
  try {
    const oauth2 = getLoginOAuth2Client(req);
    const url = oauth2.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: [
        'https://www.googleapis.com/auth/userinfo.email',
        'https://www.googleapis.com/auth/userinfo.profile',
      ],
    });
    res.json({ url });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** OAuth callback — exchange code, verify admin email, issue JWT. */
router.get('/callback', async (req, res) => {
  const { code } = req.query;
  if (req.query.error) return loginErrorRedirect(res, 'cancelled');
  if (!code) return loginErrorRedirect(res, 'failed');

  try {
    const oauth2 = getLoginOAuth2Client(req);
    const { tokens } = await oauth2.getToken(code);
    oauth2.setCredentials(tokens);

    // Fetch user info
    const oauth2Api = google.oauth2({ version: 'v2', auth: oauth2 });
    const { data } = await oauth2Api.userinfo.get();
    const email = data.email;
    const name = data.name || email.split('@')[0];
    const picture = data.picture || '';

    // Only the admin email(s) may sign in; with none set, nobody can.
    const access = checkSignIn(email, data.verified_email, await getAdminEmail());
    if (access !== 'ok') {
      logger.warn({ access }, 'Google sign-in refused');
      return loginErrorRedirect(res, access);
    }

    // Upsert user in database
    const db = await getDb();
    const existing = await db.prepare('SELECT id FROM users WHERE email = ?').get(email);

    if (existing) {
      await db.prepare(
        "UPDATE users SET name = ?, picture = ?, last_login = datetime('now') WHERE email = ?"
      ).run(name, picture, email);
    } else {
      await db.prepare(
        'INSERT INTO users (email, name, picture, role) VALUES (?, ?, ?, ?)'
      ).run(email, name, picture, 'admin');
    }

    // Fetch the full user row for the JWT payload
    const user = await db.prepare('SELECT * FROM users WHERE email = ?').get(email);

    // Issue JWT
    const token = jwt.sign(
      { id: user.id, email: user.email, name: user.name, role: user.role },
      getJwtSecret(),
      { expiresIn: JWT_EXPIRY }
    );

    // Redirect to frontend with token in query
    const frontendUrl = process.env.FRONTEND_ORIGIN || '';
    res.redirect(frontendUrl + `/dashboard?token=${encodeURIComponent(token)}`);
  } catch (err) {
    logger.error({ err }, 'Auth callback error');
    return loginErrorRedirect(res, 'failed');
  }
});

/** Return current user info from JWT. */
router.get('/me', async (req, res) => {
  const decoded = verifyRequest(req, res);
  if (!decoded) return;
  res.json({
    id: decoded.id,
    email: decoded.email,
    name: decoded.name,
    role: decoded.role,
  });
});

/** Update current user's profile details. */
router.post('/profile', async (req, res) => {
  const decoded = verifyRequest(req, res);
  if (!decoded) return;

  try {
    const { name, picture } = req.body || {};

    if (!name) {
      return res.status(400).json({ error: 'Name is required.' });
    }

    const db = await getDb();
    await db.prepare(
      'UPDATE users SET name = ?, picture = ? WHERE id = ?'
    ).run(name, picture || '', decoded.id);

    res.json({ success: true, message: 'Profile updated successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Get system settings. */
router.get('/settings', async (req, res) => {
  if (!verifyRequest(req, res)) return;

  try {
    const db = await getDb();
    const rows = await db.prepare('SELECT key, value FROM settings').all();
    
    const settingsMap = {};
    rows.forEach(r => {
      settingsMap[r.key] = r.value;
    });

    const responseSettings = {
      ADMIN_EMAIL: settingsMap['ADMIN_EMAIL'] || process.env.ADMIN_EMAIL || '',
      TRACKING_BASE_URL: settingsMap['TRACKING_BASE_URL'] || process.env.TRACKING_BASE_URL || 'http://localhost:3000',
      SCHEDULER_BATCH_SIZE: settingsMap['SCHEDULER_BATCH_SIZE'] || process.env.SCHEDULER_BATCH_SIZE || '10',
      DAILY_LIMIT_DEFAULT: settingsMap['DAILY_LIMIT_DEFAULT'] || '450',
      // Expose whether the background scheduler is enabled on the server.
      SCHEDULER_ENABLED: isSchedulerEnabled() ? 'true' : 'false',
      // Whether Google OAuth keys are set, so the UI can explain instead of failing.
      GOOGLE_OAUTH_CONFIGURED: isGoogleConfigured() ? 'true' : 'false',
    };

    res.json(responseSettings);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Update system settings. */
router.post('/settings', async (req, res) => {
  if (!verifyRequest(req, res)) return;

  try {
    const settings = req.body || {};
    const db = await getDb();

    const keys = ['ADMIN_EMAIL', 'TRACKING_BASE_URL', 'SCHEDULER_BATCH_SIZE', 'DAILY_LIMIT_DEFAULT'];
    
    for (const key of keys) {
      if (settings[key] !== undefined) {
        const existing = await db.prepare('SELECT key FROM settings WHERE key = ?').get(key);
        if (existing) {
          await db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(String(settings[key]), key);
        } else {
          await db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(key, String(settings[key]));
        }
      }
    }

    res.json({ success: true, message: 'Settings updated successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Logout placeholder (JWT is stateless — client discards token). */
router.post('/logout', (_req, res) => {
  res.json({ success: true, message: 'Token cleared on client.' });
});

module.exports = router;
