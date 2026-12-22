/**
 * lib/sessions.js — signed-in devices.
 *
 * Every sign-in creates a session row; the login token names it. Signing out
 * (one device or all of them) revokes the row, and the token stops working at
 * once, even though it has not expired.
 */

const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const TOKEN_LIFETIME = '7d';
const SEEN_EVERY_MS = 5 * 60 * 1000;

function secret() {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error('JWT_SECRET must be configured to issue and verify sign-in tokens.');
  return s;
}

function clientIp(req) {
  const fwd = String((req && req.headers && req.headers['x-forwarded-for']) || '').split(',')[0].trim();
  return fwd || (req && (req.ip || (req.socket && req.socket.remoteAddress))) || '';
}

/** Create a session for a user and return its sign-in token. */
async function startSession(db, user, req) {
  const id = crypto.randomUUID();
  const agent = String((req && req.headers && req.headers['user-agent']) || '').slice(0, 300);
  await db.prepare('INSERT INTO sessions (id, user_id, user_agent, ip_address) VALUES (?, ?, ?, ?)')
    .run(id, user.id, agent, clientIp(req));
  const token = jwt.sign({ id: user.id, sid: id }, secret(), { expiresIn: TOKEN_LIFETIME });
  return { token, sessionId: id };
}

/**
 * Resolve a Bearer token to { user, session } or a reason it can't be used:
 * 'invalid' | 'revoked' | 'suspended'.
 */
async function resolveToken(db, token) {
  let decoded;
  try {
    decoded = jwt.verify(token, secret());
  } catch (_) {
    return { error: 'invalid' };
  }
  if (!decoded || !decoded.sid || !Number.isInteger(decoded.id)) return { error: 'invalid' };
  const row = await db.prepare(`
    SELECT s.id AS sid, s.revoked_at, s.last_seen_at, u.id, u.email, u.name, u.picture, u.role, u.status
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.id = ? AND s.user_id = ?
  `).get(decoded.sid, decoded.id);
  if (!row || row.revoked_at) return { error: 'revoked' };
  if (row.status === 'suspended') return { error: 'suspended' };

  const seen = Date.parse(String(row.last_seen_at || '').replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(row.last_seen_at)) ? '' : 'Z'));
  if (!Number.isFinite(seen) || Date.now() - seen > SEEN_EVERY_MS) {
    await db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(new Date().toISOString(), row.sid);
  }
  return {
    user: { id: row.id, email: row.email, name: row.name, picture: row.picture, role: row.role, sid: row.sid },
  };
}

async function revokeSession(db, userId, sessionId) {
  const r = await db.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL')
    .run(new Date().toISOString(), sessionId, userId);
  return r.changes || 0;
}

/** Revoke every session of a user, optionally keeping one (this device). */
async function revokeAllSessions(db, userId, keepSessionId = null) {
  const now = new Date().toISOString();
  const r = keepSessionId
    ? await db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND id <> ?').run(now, userId, keepSessionId)
    : await db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(now, userId);
  return r.changes || 0;
}

module.exports = { startSession, resolveToken, revokeSession, revokeAllSessions, TOKEN_LIFETIME };
