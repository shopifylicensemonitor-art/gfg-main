/**
 * routes/search.js — the app's search box.
 *
 *   GET /api/search?q=  → { campaigns, lists, contacts, templates }
 *
 * Up to 5 of each, only your own. Needs at least 2 characters.
 */

const express = require('express');
const router = express.Router();
const { getDb } = require('../db');
const { ownerId } = require('../lib/ownership');

const EACH = 5;

router.get('/', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase().slice(0, 100);
    if (q.length < 2) return res.json({ campaigns: [], lists: [], contacts: [], templates: [] });
    const db = await getDb();
    const uid = ownerId(req);
    // Treat % and _ as plain characters.
    const like = `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`;

    const campaigns = await db.prepare(
      "SELECT id, name, status FROM campaigns WHERE user_id = ? AND LOWER(name) LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT ?"
    ).all(uid, like, EACH);
    const lists = await db.prepare(
      "SELECT list_name, COUNT(*) AS count FROM contacts WHERE user_id = ? AND LOWER(list_name) LIKE ? ESCAPE '\\' GROUP BY list_name ORDER BY list_name LIMIT ?"
    ).all(uid, like, EACH);
    const contacts = await db.prepare(
      "SELECT id, email, list_name FROM contacts WHERE user_id = ? AND (LOWER(email) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(fields, '')) LIKE ? ESCAPE '\\') ORDER BY email LIMIT ?"
    ).all(uid, like, like, EACH);
    const templates = await db.prepare(
      "SELECT id, name FROM templates WHERE user_id = ? AND LOWER(name) LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT ?"
    ).all(uid, like, EACH);

    res.json({
      campaigns,
      lists: lists.map((l) => ({ list_name: l.list_name, count: Number(l.count) || 0 })),
      contacts,
      templates,
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

module.exports = router;
