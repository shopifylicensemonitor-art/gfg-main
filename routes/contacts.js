/**
 * routes/contacts.js — the people you email, in lists.
 *
 *   GET    /api/contacts/lists             → your lists, with how many addresses work
 *   GET    /api/contacts/list/people       → one list, a page at a time (?list=, q, status, limit, offset)
 *   GET    /api/contacts/history/:email    → what you sent someone and what they answered
 *   GET    /api/contacts/:listName         → everyone on a list
 *   POST   /api/contacts/import-bulk       → { list_name, contacts }: add people
 *   POST   /api/contacts                   → add one address
 *   POST   /api/contacts/:listName/verify  → check addresses, a portion at a time
 *   POST   /api/contacts/:listName/remove  → { ids } or { status }: take people off
 *   DELETE /api/contacts/:listName         → delete a list
 */

const express = require('express');
const router = express.Router();
const { getDb } = require('../db');
const { verifyEmails, checkSyntax } = require('../lib/emailVerify');
const { cleanAddress } = require('../lib/addressRules');
const { bouncedAddresses, REASON: BOUNCED } = require('../lib/bounces');
const { isoOrNull } = require('../lib/dashboard');
const { readReply } = require('../lib/replies');
const { withoutTracking } = require('../lib/tracking');
const { ownerId } = require('../lib/ownership');
const { contactRoom } = require('../lib/limits');

/** "You can add N more contacts" message when an import is over the limit. */
async function overLimit(db, userId, adding) {
  const room = await contactRoom(db, userId, adding);
  if (room.ok) return null;
  return `Your account can hold up to ${room.limit} contacts; there is room for ${room.room} more. Remove some contacts or ask for a higher limit.`;
}

/** List all distinct contact list names with counts. */
router.get('/lists', async (req, res) => {
  try {
    const db = await getDb();
    const lists = await db.prepare(`
      SELECT list_name, COUNT(*) as count,
             SUM(CASE WHEN verify_status = 'valid' THEN 1 ELSE 0 END) AS valid,
             SUM(CASE WHEN verify_status = 'risky' THEN 1 ELSE 0 END) AS risky,
             SUM(CASE WHEN verify_status = 'invalid' THEN 1 ELSE 0 END) AS invalid,
             SUM(CASE WHEN verify_status IS NULL THEN 1 ELSE 0 END) AS unchecked
      FROM contacts
      WHERE user_id = ?
      GROUP BY list_name
      ORDER BY list_name
    `).all(ownerId(req));
    res.json(lists.map(({ list_name, ...counts }) => ({
      list_name, ...Object.fromEntries(Object.entries(counts).map(([key, n]) => [key, Number(n) || 0])),
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Retrieve configuration state for a device/IP. */
router.get('/state/retrieve', async (req, res) => {
  try {
    const db = await getDb();
    const deviceId = req.query.device_id || '';
    // Only your own saved state, by device id. (It used to fall back to "any
    // state saved from this IP address", which could show someone else's.)
    const row = deviceId
      ? await db.prepare('SELECT state_data FROM device_states WHERE device_id = ? AND user_id = ?').get(deviceId, ownerId(req))
      : null;

    if (row) {
      res.json(JSON.parse(row.state_data));
    } else {
      res.json(null);
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Save configuration state for a device/IP. */
router.post('/state/save', async (req, res) => {
  try {
    const db = await getDb();
    const { device_id: deviceId, state_data: stateData } = req.body;
    const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || req.ip;

    if (!deviceId) {
      return res.status(400).json({ error: 'device_id is required.' });
    }

    const stateStr = typeof stateData === 'string' ? stateData : JSON.stringify(stateData);

    const userId = ownerId(req);
    const existing = await db.prepare('SELECT device_id, user_id FROM device_states WHERE device_id = ?').get(deviceId);
    if (existing && existing.user_id !== userId) {
      return res.status(409).json({ error: 'This device id is taken. Reload the page to get a new one.' });
    }
    if (existing) {
      await db.prepare('UPDATE device_states SET state_data = ?, ip_address = ?, updated_at = datetime(\'now\') WHERE device_id = ? AND user_id = ?')
        .run(stateStr, ip, deviceId, userId);
    } else {
      await db.prepare('INSERT INTO device_states (device_id, ip_address, state_data, user_id) VALUES (?, ?, ?, ?)')
        .run(deviceId, ip, stateStr, userId);
    }

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const STATUSES = ['valid', 'risky', 'invalid'];

const parseFields = (saved) => {
  try {
    return JSON.parse(saved || '{}') || {};
  } catch (_) {
    return {};
  }
};

/** One list a page at a time. ?q= looks in addresses and in what the columns say, not in the columns' titles. */
router.get('/list/people', async (req, res) => {
  try {
    const db = await getDb();
    const userId = ownerId(req);
    const limit = Math.max(1, Math.min(parseInt(req.query.limit, 10) || 50, 1000));
    const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
    const q = String(req.query.q || '').trim().toLowerCase();
    const status = String(req.query.status || '');

    let where = 'k.list_name = ? AND k.user_id = ?';
    const params = [String(req.query.list || ''), userId];
    if (status === 'unchecked') where += ' AND k.verify_status IS NULL';
    else if (STATUSES.includes(status)) { where += ' AND k.verify_status = ?'; params.push(status); }
    if (q) { where += " AND (LOWER(k.email) LIKE ? OR LOWER(COALESCE(k.fields, '')) LIKE ?)"; params.push(`%${q}%`, `%${q}%`); }

    const rows = await db.prepare(`
      SELECT k.id, k.email, k.fields, k.verify_status, k.verify_reason, s.email AS blocked
      FROM contacts k LEFT JOIN suppressions s ON s.user_id = k.user_id AND s.email = LOWER(k.email)
      WHERE ${where} ORDER BY k.id${q ? '' : ' LIMIT ? OFFSET ?'}
    `).all(...params, ...(q ? [] : [limit, offset]));
    let people = rows.map(({ fields, blocked, ...k }) => ({ ...k, fields: parseFields(fields), do_not_contact: Boolean(blocked) }));
    let total;
    if (q) {
      people = people.filter((p) => [p.email, ...Object.values(p.fields)].some((v) => String(v ?? '').toLowerCase().includes(q)));
      total = people.length;
      people = people.slice(offset, offset + limit);
    } else {
      total = Number((await db.prepare(`SELECT COUNT(*) AS n FROM contacts k WHERE ${where}`).get(...params)).n);
    }
    res.json({ items: people, total });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** What you sent someone, and what they answered. */
router.get('/history/:email', async (req, res) => {
  try {
    const db = await getDb();
    const email = req.params.email.toLowerCase();
    const userId = ownerId(req);
    const sends = await db.prepare(`
      SELECT q.id, q.campaign_id, q.status, q.error, q.final_subject, q.final_body, q.scheduled_at, q.sent_at, c.name AS campaign_name
      FROM queue q LEFT JOIN campaigns c ON q.campaign_id = c.id
      WHERE LOWER(q.recipient_email) = ? AND q.user_id = ? ORDER BY q.id DESC LIMIT 50
    `).all(email, userId);
    const replies = await db.prepare(`
      SELECT id, subject, body_text, body_html, created_at FROM inbox_messages
      WHERE LOWER(sender_email) = ? AND user_id = ? ORDER BY created_at DESC, id DESC LIMIT 50
    `).all(email, userId);
    res.json({
      sends: sends.map(({ final_subject, final_body, ...q }) => ({
        ...q, subject: final_subject, body: withoutTracking(final_body), scheduled_at: isoOrNull(q.scheduled_at), sent_at: isoOrNull(q.sent_at),
      })),
      replies: replies.map(({ body_text, body_html, ...r }) => ({ ...r, text: readReply({ body_text, body_html }).text, created_at: isoOrNull(r.created_at) })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Get all contacts in a specific list, with optional pagination. */
router.get('/:listName', async (req, res) => {
  try {
    const db = await getDb();
    const limit = parseInt(req.query.limit, 10);
    const offset = parseInt(req.query.offset, 10);
    
    let query = 'SELECT * FROM contacts WHERE list_name = ? AND user_id = ?';
    const params = [req.params.listName, ownerId(req)];
    // ?status=valid|risky|invalid|unchecked filters by the saved verification result.
    const status = String(req.query.status || '');
    if (status === 'unchecked') query += ' AND verify_status IS NULL';
    else if (STATUSES.includes(status)) { query += ' AND verify_status = ?'; params.push(status); }
    query += ' ORDER BY id';
    
    if (!isNaN(limit) && limit > 0) {
      query += ' LIMIT ?';
      params.push(limit);
      if (!isNaN(offset) && offset >= 0) {
        query += ' OFFSET ?';
        params.push(offset);
      }
    }

    const contacts = await db.prepare(query).all(params);

    res.json(contacts.map((c) => ({ ...c, fields: parseFields(c.fields) })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Bulk add contacts to a list via JSON body. */
router.post('/import-bulk', async (req, res) => {
  const { list_name: listName, contacts } = req.body;
  if (!listName) return res.status(400).json({ error: 'list_name is required.' });
  if (!Array.isArray(contacts)) return res.status(400).json({ error: 'contacts array is required.' });

  try {
    const db = await getDb();

    // Fetch existing emails to prevent duplicates efficiently
    const userId = ownerId(req);
    const existing = await db.prepare('SELECT email FROM contacts WHERE list_name = ? AND user_id = ?').all(listName, userId);
    const existingEmails = new Set(existing.map(row => row.email.toLowerCase()));

    const contactsToInsert = [];
    const seenInRequest = new Set();
    let added = 0;
    let skipped = 0;

    for (const c of contacts) {
      const email = cleanAddress(c.email);
      if (checkSyntax(email)) {
        skipped++;
        continue;
      }
      const emailLower = email.toLowerCase();
      if (existingEmails.has(emailLower) || seenInRequest.has(emailLower)) {
        skipped++;
        continue;
      }
      seenInRequest.add(emailLower);
      
      contactsToInsert.push({
        email,
        fieldsJson: JSON.stringify(c.fields || {})
      });
    }

    const limitError = await overLimit(db, userId, contactsToInsert.length);
    if (limitError) return res.status(400).json({ error: limitError });

    // Bulk insert in chunks of 200 using a transaction
    if (contactsToInsert.length > 0) {
      const insertTransaction = db.transaction(async (txDb) => {
        const chunkSize = 200;
        for (let i = 0; i < contactsToInsert.length; i += chunkSize) {
          const chunk = contactsToInsert.slice(i, i + chunkSize);
          const placeholders = chunk.map(() => '(?, ?, ?, ?)').join(', ');
          const sql = `INSERT INTO contacts (list_name, email, fields, user_id) VALUES ${placeholders}`;
          const params = [];
          chunk.forEach(item => {
            params.push(listName, item.email, item.fieldsJson, userId);
          });
          await txDb.prepare(sql).run(params);
          added += chunk.length;
        }
      });
      await insertTransaction();
    }

    res.json({
      success: true,
      added,
      skipped,
      total: added + skipped,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Add a single contact to a list. */
router.post('/', async (req, res) => {
  const { list_name, email } = req.body;
  if (!list_name || !email) {
    return res.status(400).json({ error: 'list_name and email are required.' });
  }

  try {
    const db = await getDb();
    const userId = ownerId(req);
    const existing = await db.prepare(
      'SELECT id FROM contacts WHERE list_name = ? AND email = ? AND user_id = ?'
    ).get(list_name, email, userId);

    if (existing) {
      return res.status(409).json({ error: 'Contact already exists in this list.' });
    }
    const limitError = await overLimit(db, userId, 1);
    if (limitError) return res.status(400).json({ error: limitError });

    const result = await db.prepare(
      'INSERT INTO contacts (list_name, email, user_id) VALUES (?, ?, ?)'
    ).run(list_name, email, userId);
    res.json({ success: true, id: result.lastInsertRowid });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Put a misspelled address right: { id, email }. It counts as not checked yet. */
router.post('/:listName/correct', async (req, res) => {
  const email = cleanAddress(req.body && req.body.email).toLowerCase();
  if (checkSyntax(email)) return res.status(400).json({ error: 'That isn’t a complete email address.' });
  try {
    const db = await getDb();
    const userId = ownerId(req);
    const id = Number(req.body.id);
    const person = await db.prepare('SELECT id FROM contacts WHERE id = ? AND list_name = ? AND user_id = ?').get(id, req.params.listName, userId);
    if (!person) return res.status(404).json({ error: 'They’re no longer on this list.' });
    const twin = await db.prepare('SELECT id FROM contacts WHERE list_name = ? AND user_id = ? AND LOWER(email) = ? AND id <> ?').get(req.params.listName, userId, email, id);
    if (twin) return res.status(409).json({ error: `${email} is already on this list. Take this one off instead.` });
    await db.prepare('UPDATE contacts SET email = ?, verify_status = NULL, verify_reason = NULL, verified_at = NULL WHERE id = ? AND user_id = ?').run(email, id, userId);
    res.json({ success: true, email });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** So many at a time: looking up slow domains must fit in one request. */
const CHECK_AT_ONCE = 100;

/**
 * Check a portion of a list and keep the results, so lists show them and a
 * launch can skip invalid ones. { after }: the last id already done;
 * { only: 'unchecked' }: new addresses only; { ids }: just these.
 * Answers with `last`, to go on from, or null when that was the end.
 */
router.post('/:listName/verify', async (req, res) => {
  try {
    const db = await getDb();
    const userId = ownerId(req);
    const { after, only, ids } = req.body || {};
    let where = 'list_name = ? AND user_id = ? AND id > ?';
    const params = [req.params.listName, userId, Number(after) || 0];
    if (only === 'unchecked') where += ' AND verify_status IS NULL';
    if (Array.isArray(ids)) {
      const wanted = ids.map(Number).filter(Number.isInteger).slice(0, 1000);
      if (wanted.length === 0) return res.status(400).json({ error: 'Choose who to check.' });
      where += ` AND id IN (${wanted.map(() => '?').join(', ')})`;
      params.push(...wanted);
    }
    const rows = await db.prepare(`SELECT id, email FROM contacts WHERE ${where} ORDER BY id LIMIT ?`).all(...params, CHECK_AT_ONCE);
    const { results, summary } = await verifyEmails(rows.map((r) => r.email), { concurrency: 25, timeoutMs: 3000 });

    // What really came back beats any guess.
    const bounced = await bouncedAddresses(db, userId);
    for (const r of results) {
      if (!bounced.has(r.email)) continue;
      summary[r.status] -= 1;
      summary.invalid += 1;
      Object.assign(r, { status: 'invalid', reasons: [BOUNCED] });
    }

    // The same answer goes to many: one update for each kind.
    const same = new Map();
    results.forEach((r, i) => {
      const reason = (r.reasons || []).join('; ').slice(0, 300) || null;
      const key = JSON.stringify([r.status, reason]);
      if (!same.has(key)) same.set(key, { status: r.status, reason, ids: [] });
      same.get(key).ids.push(rows[i].id);
    });
    const at = new Date().toISOString();
    await db.transaction(async (tx) => {
      for (const g of same.values()) {
        await tx.prepare(`UPDATE contacts SET verify_status = ?, verify_reason = ?, verified_at = ? WHERE user_id = ? AND id IN (${g.ids.map(() => '?').join(', ')})`)
          .run(g.status, g.reason, at, userId, ...g.ids);
      }
    })();
    res.json({ summary, last: rows.length === CHECK_AT_ONCE ? rows[rows.length - 1].id : null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Take people off a list: { ids }, or everyone with a result, such as { status: 'invalid' }. */
router.post('/:listName/remove', async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isInteger) : [];
  const status = STATUSES.includes(req.body?.status) ? req.body.status : null;
  if (ids.length === 0 && !status) return res.status(400).json({ error: 'Choose who to take off the list.' });
  try {
    const db = await getDb();
    const from = 'DELETE FROM contacts WHERE list_name = ? AND user_id = ?';
    const params = [req.params.listName, ownerId(req)];
    let removed = 0;
    if (status) removed = (await db.prepare(`${from} AND verify_status = ?`).run(...params, status)).changes || 0;
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      removed += (await db.prepare(`${from} AND id IN (${chunk.map(() => '?').join(', ')})`).run(...params, ...chunk)).changes || 0;
    }
    res.json({ success: true, removed });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Delete an entire contact list. */
router.delete('/:listName', async (req, res) => {
  try {
    const db = await getDb();
    const result = await db.prepare('DELETE FROM contacts WHERE list_name = ? AND user_id = ?').run(req.params.listName, ownerId(req));
    res.json({ success: true, deleted: result.changes });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;

