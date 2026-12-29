/**
 * routes/me.js — your own account: profile, plan & usage, signed-in devices,
 * activity history, data export and account deletion.
 *
 *   GET    /api/me                      → profile, limits, usage
 *   GET    /api/me/sessions             → signed-in devices
 *   DELETE /api/me/sessions/:sid        → sign one device out
 *   POST   /api/me/sessions/revoke-all  → sign out everywhere except here
 *   GET    /api/me/events               → account history
 *   GET    /api/me/export               → all your data as JSON (secrets left out)
 *   DELETE /api/me                      → delete the account (body: { confirm_email })
 */

const express = require('express');
const router = express.Router();
const { getDb } = require('../db');
const { ownerId } = require('../lib/ownership');
const { loadLimits, usageFor } = require('../lib/limits');
const { revokeSession, revokeAllSessions } = require('../lib/sessions');
const { recordEvent } = require('../lib/events');

router.get('/', async (req, res) => {
  try {
    const db = await getDb();
    const uid = ownerId(req);
    const user = await db.prepare('SELECT id, email, name, picture, role, status, created_at, last_login FROM users WHERE id = ?').get(uid);
    res.json({
      ...user,
      is_admin: req.user.isAdmin,
      limits: await loadLimits(db, uid),
      usage: await usageFor(db, uid),
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.get('/sessions', async (req, res) => {
  try {
    const db = await getDb();
    const rows = await db.prepare(`
      SELECT id, user_agent, ip_address, created_at, last_seen_at
      FROM sessions WHERE user_id = ? AND revoked_at IS NULL
      ORDER BY COALESCE(last_seen_at, created_at) DESC
    `).all(ownerId(req));
    res.json(rows.map((r) => ({ ...r, current: r.id === req.user.sid })));
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.delete('/sessions/:sid', async (req, res) => {
  try {
    const db = await getDb();
    const done = await revokeSession(db, ownerId(req), req.params.sid);
    if (!done) return res.status(404).json({ error: 'Session not found.' });
    await recordEvent(db, ownerId(req), 'session.revoked', 'Signed out one device');
    res.json({ success: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.post('/sessions/revoke-all', async (req, res) => {
  try {
    const db = await getDb();
    const count = await revokeAllSessions(db, ownerId(req), req.user.sid);
    await recordEvent(db, ownerId(req), 'session.revoked_all', `Signed out ${count} other device(s)`);
    res.json({ success: true, revoked: count });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.get('/events', async (req, res) => {
  try {
    const db = await getDb();
    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
    const rows = await db.prepare('SELECT id, type, detail, created_at FROM account_events WHERE user_id = ? ORDER BY id DESC LIMIT ?')
      .all(ownerId(req), limit);
    res.json(rows);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// What an export includes. Passwords, mailbox tokens and AI keys are left out.
const EXPORT = {
  accounts: 'SELECT id, email, aliases, send_as, reply_to, type, display_name, status, daily_limit, created_at FROM accounts WHERE user_id = ?',
  contacts: 'SELECT list_name, email, fields, verify_status, verify_reason, verified_at, created_at FROM contacts WHERE user_id = ?',
  manual_sends: 'SELECT method, recipient_count, subject, detail, sent_at FROM manual_sends WHERE user_id = ?',
  campaigns: 'SELECT * FROM campaigns WHERE user_id = ?',
  campaign_steps: 'SELECT s.* FROM campaign_steps s JOIN campaigns c ON c.id = s.campaign_id WHERE c.user_id = ?',
  templates: 'SELECT name, subject, body_html, body_plain, created_at FROM templates WHERE user_id = ?',
  sends: 'SELECT campaign_id, recipient_email, status, sent_at, opens_count, clicks_count, error FROM queue WHERE user_id = ?',
  logs: 'SELECT campaign_id, recipient_email, status, message, created_at FROM logs WHERE user_id = ?',
  inbox: 'SELECT sender_email, recipient_email, subject, body_text, created_at AS received_at, sentiment, reply_text AS your_reply, replied_at FROM inbox_messages WHERE user_id = ?',
  suppressions: 'SELECT email, source, created_at FROM suppressions WHERE user_id = ?',
  bounces: 'SELECT email, created_at FROM bounces WHERE user_id = ?',
  ai_rules: 'SELECT rule_type, content FROM user_ai_rules WHERE user_id = ?',
  settings: 'SELECT key, value FROM user_settings WHERE user_id = ?',
  history: 'SELECT type, detail, created_at FROM account_events WHERE user_id = ?',
};

router.get('/export', async (req, res) => {
  try {
    const db = await getDb();
    const uid = ownerId(req);
    const out = {
      exported_at: new Date().toISOString(),
      profile: await db.prepare('SELECT email, name, picture, created_at FROM users WHERE id = ?').get(uid),
    };
    for (const [key, sql] of Object.entries(EXPORT)) {
      try {
        out[key] = await db.prepare(sql).all(uid);
      } catch (_) {
        out[key] = []; // a column missing on an older database must not break the export
      }
    }
    await recordEvent(db, uid, 'data.exported', '');
    res.setHeader('Content-Disposition', `attachment; filename="peak-xender-export-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json(out);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

/** Delete the account and everything in it. The person types their email to confirm. */
router.delete('/', async (req, res) => {
  try {
    const db = await getDb();
    const uid = ownerId(req);
    const typed = String((req.body && req.body.confirm_email) || '').trim().toLowerCase();
    if (!typed || typed !== String(req.user.email || '').toLowerCase()) {
      return res.status(400).json({ error: 'Type your account email to confirm.' });
    }
    await deleteAccountData(db, uid);
    res.json({ success: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

async function deleteAccountData(db, uid) {
  const run = db.transaction(async (tx) => {
    const campaignIds = 'SELECT id FROM campaigns WHERE user_id = ?';
    await tx.prepare(`DELETE FROM campaign_recipients WHERE campaign_id IN (${campaignIds})`).run(uid);
    await tx.prepare(`DELETE FROM campaign_steps WHERE campaign_id IN (${campaignIds})`).run(uid);
    for (const table of ['queue', 'logs', 'inbox_messages', 'campaigns', 'contacts', 'templates', 'accounts',
      'ai_config', 'device_states', 'user_ai_rules', 'user_settings', 'suppressions', 'bounces', 'manual_sends', 'account_events', 'sessions']) {
      await tx.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(uid);
    }
    await tx.prepare('DELETE FROM users WHERE id = ?').run(uid);
  });
  await run();
}

router.deleteAccountData = deleteAccountData;
module.exports = router;
