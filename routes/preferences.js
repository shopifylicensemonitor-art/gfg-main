/**
 * routes/preferences.js — how you like the app laid out, saved on the server
 * so it follows you to every device and the Android app.
 *
 *   GET /api/preferences          → { key: value, ... }
 *   PUT /api/preferences/:key     { value }   (any JSON, up to 20 KB)
 *   DELETE /api/preferences/:key  → back to the default
 */

const express = require('express');
const router = express.Router();
const { getDb } = require('../db');
const { ownerId } = require('../lib/ownership');

// What can be stored. Each is the screen's own JSON.
const KEYS = new Set([
  'dashboard_sections', // which Dashboard sections show, and their order
  'hidden_nav',         // menu items you hid
  'density',            // comfortable | compact
  'theme',              // dark | light | system
  'accent',             // the main colour, as #rrggbb
  'eye_care',           // true: warmer, softer colours
  'email_fonts',        // your own fonts for emails: [{ name, kind }]
  'goal_alarm',         // Goal & Alarm settings
  'targets',            // daily / weekly targets
  'chart_type',         // chart style on the Dashboard
  'csv_mappings',       // remembered CSV column mappings
  'quick_send',         // Quick Send defaults
  'mobile_tabs',        // the 4 bottom tabs on phones
  'start_page',         // the page that opens after sign-in
  'setup_hidden',       // you closed the first-run checklist on Home
]);
const PREFIX = 'pref:';
const MAX_BYTES = 20 * 1024;

router.get('/', async (req, res) => {
  try {
    const db = await getDb();
    const rows = await db.prepare("SELECT key, value FROM user_settings WHERE user_id = ? AND key LIKE 'pref:%'").all(ownerId(req));
    const out = {};
    for (const r of rows) {
      try { out[r.key.slice(PREFIX.length)] = JSON.parse(r.value); } catch (_) { /* skip a damaged value */ }
    }
    res.json(out);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.put('/:key', async (req, res) => {
  const key = String(req.params.key);
  if (!KEYS.has(key)) return res.status(400).json({ error: `Unknown preference "${key}".` });
  if (!req.body || !('value' in req.body)) return res.status(400).json({ error: 'Send { value }.' });
  const value = JSON.stringify(req.body.value);
  if (Buffer.byteLength(value) > MAX_BYTES) return res.status(400).json({ error: 'That preference is too large.' });
  try {
    const db = await getDb();
    await db.prepare(`INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)
      ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value`).run(ownerId(req), PREFIX + key, value);
    res.json({ success: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.delete('/:key', async (req, res) => {
  try {
    const db = await getDb();
    await db.prepare('DELETE FROM user_settings WHERE user_id = ? AND key = ?').run(ownerId(req), PREFIX + String(req.params.key));
    res.json({ success: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.KEYS = KEYS;
module.exports = router;
