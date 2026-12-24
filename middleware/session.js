/**
 * middleware/session.js — sign-in check for protected routes.
 *
 * A Bearer token must name a live session of an active user. req.user is
 * then { id, email, name, picture, role, sid, isAdmin } read from the
 * database, so a revoked session or a suspended account stops at once.
 */

const { getDb } = require('../db');
const { resolveToken } = require('../lib/sessions');
const { isAdminEmail } = require('../lib/adminAccess');

// Only the Gmail connect callback is public: Google redirects the browser
// there, and it proves who connected through its signed `state`.
const PUBLIC_PATHS = new Set(['/api/accounts/callback']);

const MESSAGES = {
  invalid: 'Unauthorized. Invalid or expired token.',
  revoked: 'You were signed out. Please sign in again.',
};

/** ADMIN_EMAIL from the environment, else the saved setting. */
async function adminEmails(db) {
  if (process.env.ADMIN_EMAIL) return process.env.ADMIN_EMAIL;
  try {
    const row = await db.prepare("SELECT value FROM settings WHERE key = 'ADMIN_EMAIL'").get();
    return (row && row.value) || '';
  } catch (_) {
    return '';
  }
}

async function requireAuth(req, res, next) {
  if (PUBLIC_PATHS.has(`${req.baseUrl}${req.path}`)) return next();

  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized. Please sign in.' });
  }
  if (!process.env.JWT_SECRET) {
    return res.status(401).json({ error: 'Unauthorized. JWT authentication is not configured.' });
  }

  try {
    const db = await getDb();
    const result = await resolveToken(db, authHeader.slice(7).trim());
    if (result.error === 'suspended') {
      return res.status(403).json({ error: 'This account is suspended. Contact support.', code: 'suspended' });
    }
    if (result.error) return res.status(401).json({ error: MESSAGES[result.error] || MESSAGES.invalid });
    // Admin rights follow ADMIN_EMAIL live, not whatever was true at sign-in.
    req.user = { ...result.user, isAdmin: isAdminEmail(result.user.email, await adminEmails(db)) };
    return next();
  } catch (err) {
    return next(err);
  }
}

/** For the admin area: only platform admins. */
function requireAdmin(req, res, next) {
  if (!req.user || !req.user.isAdmin) return res.status(403).json({ error: 'Admins only.' });
  return next();
}

module.exports = { requireAuth, requireAdmin, adminEmails };
