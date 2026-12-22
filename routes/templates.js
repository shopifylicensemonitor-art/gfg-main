/**
 * routes/templates.js — Email template CRUD.
 *
 * Endpoints:
 *   GET    /api/templates      → List all templates
 *   GET    /api/templates/:id  → Get single template
 *   POST   /api/templates      → Create template
 *   PUT    /api/templates/:id  → Update template
 *   DELETE /api/templates/:id  → Delete template
 */

const express = require('express');
const router = express.Router();
const { getDb } = require('../db');
const { ownerId, requireOwned } = require('../lib/ownership');

// Every /:id route below works only on a template the signed-in user owns.
router.param('id', requireOwned('templates'));

/** List all templates. */
router.get('/', async (req, res) => {
  try {
    const db = await getDb();
    const templates = await db.prepare('SELECT * FROM templates WHERE user_id = ? ORDER BY created_at DESC').all(ownerId(req));
    res.json(templates);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Get single template. */
router.get('/:id', async (req, res) => {
  try {
    const db = await getDb();
    const template = await db.prepare('SELECT * FROM templates WHERE id = ? AND user_id = ?').get(req.params.id, ownerId(req));
    if (!template) return res.status(404).json({ error: 'Not found.' });
    res.json(template);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Create a template. */
router.post('/', async (req, res) => {
  const { name, subject, body_html, body_plain } = req.body;
  if (!name || !subject) {
    return res.status(400).json({ error: 'name and subject are required.' });
  }

  try {
    const db = await getDb();
    const result = await db.prepare(`
      INSERT INTO templates (name, subject, body_html, body_plain, user_id)
      VALUES (?, ?, ?, ?, ?)
    `).run(name, subject, body_html || '', body_plain || '', ownerId(req));
    res.json({ success: true, id: result.lastInsertRowid });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Update a template. */
router.put('/:id', async (req, res) => {
  const { name, subject, body_html, body_plain } = req.body;
  try {
    const db = await getDb();
    await db.prepare(`
      UPDATE templates SET name = ?, subject = ?, body_html = ?, body_plain = ?
      WHERE id = ? AND user_id = ?
    `).run(name, subject, body_html || '', body_plain || '', req.params.id, ownerId(req));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Delete a template. */
router.delete('/:id', async (req, res) => {
  try {
    const db = await getDb();
    await db.prepare('DELETE FROM templates WHERE id = ? AND user_id = ?').run(req.params.id, ownerId(req));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
