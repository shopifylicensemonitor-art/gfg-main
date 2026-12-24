/**
 * routes/admin.js — the platform admin area (ADMIN_EMAIL addresses only).
 * Admins see accounts and usage, suspend or restore an account and set its
 * limits. They do not see customers' contacts, emails or inbox.
 *
 *   GET  /api/admin/overview
 *   GET  /api/admin/users
 *   POST /api/admin/users/:id/suspend   { reason }
 *   POST /api/admin/users/:id/restore
 *   POST /api/admin/users/:id/limits    { max_mailboxes, max_contacts, max_daily_sends } (null = default)
 */

const express = require('express');
const router = express.Router();
const { getDb } = require('../db');
const { limitsFor } = require('../lib/limits');
const { revokeAllSessions } = require('../lib/sessions');
const { recordEvent } = require('../lib/events');

const num = async (db, sql, ...p) => Number(((await db.prepare(sql).get(...p)) || {}).n) || 0;

router.get('/overview', async (_req, res) => {
  try {
    const db = await getDb();
    const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
    res.json({
      users: await num(db, 'SELECT COUNT(*) AS n FROM users'),
      suspended: await num(db, "SELECT COUNT(*) AS n FROM users WHERE status = 'suspended'"),
      new_this_week: await num(db, 'SELECT COUNT(*) AS n FROM users WHERE created_at >= ?', weekAgo.replace('T', ' ').slice(0, 19)),
      mailboxes: await num(db, 'SELECT COUNT(*) AS n FROM accounts'),
      sent_today: await num(db, 'SELECT COALESCE(SUM(daily_sent), 0) AS n FROM accounts'),
      sending_campaigns: await num(db, "SELECT COUNT(*) AS n FROM campaigns WHERE status = 'sending'"),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/users', async (_req, res) => {
  try {
    const db = await getDb();
    const users = await db.prepare(`
      SELECT u.id, u.email, u.name, u.role, u.status, u.suspended_reason, u.created_at, u.last_login,
             u.max_mailboxes, u.max_contacts, u.max_daily_sends,
             (SELECT COUNT(*) FROM accounts a WHERE a.user_id = u.id) AS mailboxes,
             (SELECT COUNT(*) FROM contacts c WHERE c.user_id = u.id) AS contacts,
             (SELECT COALESCE(SUM(a.daily_sent), 0) FROM accounts a WHERE a.user_id = u.id) AS sent_today,
             (SELECT COUNT(*) FROM campaigns c WHERE c.user_id = u.id) AS campaigns
      FROM users u
      ORDER BY u.id
    `).all();
    res.json(users.map((u) => ({ ...u, limits: limitsFor(u) })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function findUser(db, id) {
  const uid = parseInt(id, 10);
  if (!Number.isInteger(uid)) return null;
  return db.prepare('SELECT id, email FROM users WHERE id = ?').get(uid);
}

router.post('/users/:id/suspend', async (req, res) => {
  try {
    const db = await getDb();
    const user = await findUser(db, req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    if (user.id === req.user.id) return res.status(400).json({ error: 'You cannot suspend your own account.' });
    const reason = String((req.body && req.body.reason) || '').slice(0, 300);
    await db.prepare("UPDATE users SET status = 'suspended', suspended_reason = ? WHERE id = ?").run(reason, user.id);
    // Stop their sending and sign them out everywhere.
    await db.prepare("UPDATE campaigns SET status = 'paused' WHERE user_id = ? AND status = 'sending'").run(user.id);
    await revokeAllSessions(db, user.id, null);
    await recordEvent(db, user.id, 'account.suspended', reason);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/users/:id/restore', async (req, res) => {
  try {
    const db = await getDb();
    const user = await findUser(db, req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    await db.prepare("UPDATE users SET status = 'active', suspended_reason = NULL WHERE id = ?").run(user.id);
    await recordEvent(db, user.id, 'account.restored', '');
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/users/:id/limits', async (req, res) => {
  try {
    const db = await getDb();
    const user = await findUser(db, req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    const body = req.body || {};
    const value = (v) => {
      if (v === null || v === '' || v === undefined) return null;
      const n = parseInt(v, 10);
      if (!Number.isInteger(n) || n < 0) throw Object.assign(new Error('Limits must be whole numbers of 0 or more.'), { status: 400 });
      return n;
    };
    const next = [value(body.max_mailboxes), value(body.max_contacts), value(body.max_daily_sends)];
    await db.prepare('UPDATE users SET max_mailboxes = ?, max_contacts = ?, max_daily_sends = ? WHERE id = ?').run(...next, user.id);
    await recordEvent(db, user.id, 'limits.changed', `mailboxes=${next[0] ?? 'default'}, contacts=${next[1] ?? 'default'}, daily=${next[2] ?? 'default'}`);
    res.json({ success: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

module.exports = router;
