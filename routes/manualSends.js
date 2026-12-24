/**
 * routes/manualSends.js — the Send Tracker's history (emails sent through
 * mailto links and BCC batches), kept on the server instead of one browser.
 *
 *   GET    /api/manual-sends?limit=&since=   → [{ id, method, recipient_count, subject, detail, sent_at }]
 *   POST   /api/manual-sends                 { items: [{ client_id?, method, recipient_count, subject?, detail?, sent_at? }] }
 *          One entry or a one-time import of this browser's history; the same
 *          client_id is never stored twice, so importing again is safe.
 *   DELETE /api/manual-sends/:id
 */

const express = require('express');
const router = express.Router();
const { getDb } = require('../db');
const { ownerId } = require('../lib/ownership');

const METHODS = new Set(['mailto', 'bcc', 'gmail', 'outlook', 'copy', 'other']);

function cleanItem(raw) {
  const count = parseInt(raw && raw.recipient_count, 10);
  const when = raw && raw.sent_at ? new Date(raw.sent_at) : new Date();
  return {
    client_id: raw && raw.client_id ? String(raw.client_id).slice(0, 80) : null,
    method: METHODS.has(String(raw && raw.method)) ? String(raw.method) : 'other',
    recipient_count: Number.isInteger(count) && count >= 0 ? Math.min(count, 100000) : 0,
    subject: raw && raw.subject ? String(raw.subject).slice(0, 300) : null,
    detail: raw && raw.detail ? String(typeof raw.detail === 'string' ? raw.detail : JSON.stringify(raw.detail)).slice(0, 2000) : null,
    sent_at: Number.isNaN(when.getTime()) ? new Date().toISOString() : when.toISOString(),
  };
}

router.get('/', async (req, res) => {
  try {
    const db = await getDb();
    const limit = Math.min(parseInt(req.query.limit, 10) || 200, 2000);
    const since = req.query.since ? new Date(String(req.query.since)) : null;
    const rows = since && !Number.isNaN(since.getTime())
      ? await db.prepare('SELECT id, method, recipient_count, subject, detail, sent_at FROM manual_sends WHERE user_id = ? AND sent_at >= ? ORDER BY sent_at DESC LIMIT ?')
        .all(ownerId(req), since.toISOString(), limit)
      : await db.prepare('SELECT id, method, recipient_count, subject, detail, sent_at FROM manual_sends WHERE user_id = ? ORDER BY sent_at DESC LIMIT ?')
        .all(ownerId(req), limit);
    res.json(rows);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.post('/', async (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : (req.body ? [req.body] : []);
  if (items.length === 0) return res.status(400).json({ error: 'Send at least one entry.' });
  if (items.length > 5000) return res.status(400).json({ error: 'Import up to 5,000 entries at a time.' });
  try {
    const db = await getDb();
    const uid = ownerId(req);
    let added = 0;
    const run = db.transaction(async (tx) => {
      for (const raw of items) {
        const it = cleanItem(raw);
        const r = await tx.prepare(`INSERT INTO manual_sends (user_id, client_id, method, recipient_count, subject, detail, sent_at)
          VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, client_id) DO NOTHING`)
          .run(uid, it.client_id, it.method, it.recipient_count, it.subject, it.detail, it.sent_at);
        added += r.changes || 0;
      }
    });
    await run();
    res.json({ success: true, added });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const db = await getDb();
    const r = await db.prepare('DELETE FROM manual_sends WHERE id = ? AND user_id = ?').run(Number(req.params.id), ownerId(req));
    if (!r.changes) return res.status(404).json({ error: 'Not found.' });
    res.json({ success: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

module.exports = router;
