/**
 * routes/suppressions.js — your "Do not contact" list.
 *
 * People who unsubscribed land here automatically; you can add or remove
 * addresses yourself. Launch and the sending worker never email anyone on it.
 *
 *   GET    /api/suppressions?q=&limit=&offset=  → { items, total }
 *   POST   /api/suppressions                    { emails: [...] } → { added }
 *   DELETE /api/suppressions/:email
 */

const express = require('express');
const router = express.Router();
const { getDb } = require('../db');
const { ownerId } = require('../lib/ownership');
const { recordEvent } = require('../lib/events');
const { isoOrNull } = require('../lib/dashboard');

const EMAIL_SHAPE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/;

router.get('/', async (req, res) => {
  try {
    const db = await getDb();
    const uid = ownerId(req);
    const limit = Math.min(parseInt(req.query.limit, 10) || 100, 1000);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    const q = String(req.query.q || '').trim().toLowerCase();
    const where = q ? 'WHERE user_id = ? AND email LIKE ?' : 'WHERE user_id = ?';
    const params = q ? [uid, `%${q}%`] : [uid];
    const items = await db.prepare(`SELECT email, source, created_at FROM suppressions ${where} ORDER BY created_at DESC, email LIMIT ? OFFSET ?`)
      .all(...params, limit, offset);
    const total = Number(((await db.prepare(`SELECT COUNT(*) AS n FROM suppressions ${where}`).get(...params)) || {}).n) || 0;
    res.json({ items: items.map((i) => ({ ...i, created_at: isoOrNull(i.created_at) })), total });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.post('/', async (req, res) => {
  const raw = Array.isArray(req.body?.emails) ? req.body.emails : [];
  const emails = [...new Set(raw.map((e) => String(e || '').trim().toLowerCase()).filter((e) => EMAIL_SHAPE.test(e)))];
  if (emails.length === 0) return res.status(400).json({ error: 'Add at least one email address.' });
  if (emails.length > 10000) return res.status(400).json({ error: 'Add up to 10,000 addresses at a time.' });
  try {
    const db = await getDb();
    const uid = ownerId(req);
    let added = 0;
    const run = db.transaction(async (tx) => {
      for (const email of emails) {
        const r = await tx.prepare(`INSERT INTO suppressions (user_id, email, source) VALUES (?, ?, 'manual')
          ON CONFLICT (user_id, email) DO NOTHING`).run(uid, email);
        added += r.changes || 0;
        // Stop anything already waiting to go to them.
        await tx.prepare("DELETE FROM queue WHERE user_id = ? AND LOWER(recipient_email) = ? AND status = 'pending'").run(uid, email);
        await tx.prepare(`UPDATE campaign_recipients SET status = 'unsubscribed'
          WHERE LOWER(recipient_email) = ? AND status = 'active' AND campaign_id IN (SELECT id FROM campaigns WHERE user_id = ?)`).run(email, uid);
      }
    });
    await run();
    await recordEvent(db, uid, 'suppressions.added', `${added} address(es)`);
    res.json({ success: true, added, skipped_invalid: raw.length - emails.length });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.delete('/:email', async (req, res) => {
  try {
    const db = await getDb();
    const r = await db.prepare('DELETE FROM suppressions WHERE user_id = ? AND email = ?')
      .run(ownerId(req), String(req.params.email || '').trim().toLowerCase());
    if (!r.changes) return res.status(404).json({ error: 'That address is not on your list.' });
    res.json({ success: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

module.exports = router;
