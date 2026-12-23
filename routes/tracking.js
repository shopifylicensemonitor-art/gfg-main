/**
 * routes/tracking.js — Open & Click tracking redirectors.
 *
 * Exposes:
 *   GET /api/track/open/:queue_item_id   → Serve 1x1 pixel and increment opens_count
 *   GET /api/track/click/:queue_item_id  → Redirect and increment clicks_count
 *
 * NOTE: These endpoints must be unprotected so external email clients can reach them.
 */

const express = require('express');
const router = express.Router();
const { getDb } = require('../db');
const logger = require('../logger');
const { verifyUnsubscribeToken } = require('../lib/unsubscribe');

function page(title, text, extra = '') {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>body{font-family:system-ui,sans-serif;background:#0f172a;color:#e2e8f0;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}
.c{max-width:420px;padding:32px;border:1px solid #334155;border-radius:16px;text-align:center}button{background:#6366f1;color:#fff;border:0;border-radius:10px;padding:10px 18px;font-size:15px;cursor:pointer}</style></head>
<body><div class="c"><h2>${title}</h2><p>${text}</p>${extra}</div></body></html>`;
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The sender's company name (Settings → General), if they set one. */
async function companyFor(queueId) {
  try {
    const db = await getDb();
    const row = await db.prepare(`SELECT s.value FROM queue q JOIN user_settings s ON s.user_id = q.user_id AND s.key = 'COMPANY_NAME' WHERE q.id = ?`).get(queueId);
    const name = row && String(row.value || '').trim();
    return name ? escapeHtml(name.slice(0, 80)) : '';
  } catch (_) {
    return '';
  }
}

/**
 * Opt-outs are per sender: unsubscribing from one Peak Xender customer's
 * emails stops that customer's emails, not other customers'.
 */
async function recordUnsubscribe(id, source) {
  const db = await getDb();
  const item = await db.prepare('SELECT recipient_email, campaign_id, user_id FROM queue WHERE id = ?').get(id);
  if (!item || !item.recipient_email || !item.user_id) return null;
  const email = String(item.recipient_email).toLowerCase();
  await db.prepare(`INSERT INTO suppressions (user_id, email, source) VALUES (?, ?, ?)
    ON CONFLICT (user_id, email) DO NOTHING`).run(item.user_id, email, source);
  await db.prepare(`UPDATE campaign_recipients SET status = 'unsubscribed'
    WHERE LOWER(recipient_email) = ? AND campaign_id IN (SELECT id FROM campaigns WHERE user_id = ?)`).run(email, item.user_id);
  await db.prepare("DELETE FROM queue WHERE LOWER(recipient_email) = ? AND status = 'pending' AND user_id = ?").run(email, item.user_id);
  return email;
}

/** Unsubscribe page: GET only shows a button, so link scanners cannot unsubscribe people. */
router.get('/unsubscribe/:id', async (req, res) => {
  const { id } = req.params;
  if (!verifyUnsubscribeToken(id, req.query.t)) {
    return res.status(400).send(page('Link not valid', 'This unsubscribe link is invalid or incomplete.'));
  }
  const action = `${req.baseUrl}/unsubscribe/${encodeURIComponent(id)}?t=${encodeURIComponent(req.query.t)}`;
  const company = await companyFor(id);
  res.send(page('Unsubscribe', company ? `Stop receiving emails from ${company}?` : 'Stop receiving these emails?',
    `<form method="POST" action="${action}"><button type="submit">Unsubscribe</button></form>`));
});

/** One-click unsubscribe (RFC 8058) and the page's button. */
router.post('/unsubscribe/:id', async (req, res) => {
  const { id } = req.params;
  if (!verifyUnsubscribeToken(id, req.query.t)) {
    return res.status(400).send(page('Link not valid', 'This unsubscribe link is invalid or incomplete.'));
  }
  try {
    const email = await recordUnsubscribe(id, req.body && req.body['List-Unsubscribe'] ? 'one-click' : 'link');
    if (!email) return res.status(404).send(page('Not found', 'We could not find this email.'));
    const company = await companyFor(id);
    res.send(page('Unsubscribed', company ? `You will not receive further emails from ${company}.` : 'You will not receive further emails from this sender.'));
  } catch (err) {
    logger.error({ err, queueItemId: id }, 'Unsubscribe failed');
    res.status(500).send(page('Something went wrong', 'Please try again later.'));
  }
});

// Transparent 1x1 GIF tracking pixel
const pixel = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

/** Track Email Open. */
router.get('/open/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const db = await getDb();
    await db.prepare('UPDATE queue SET opens_count = opens_count + 1 WHERE id = ?').run(id);
  } catch (err) {
    logger.error({ err, queueItemId: id }, 'Error registering open on queue item');
  }

  res.writeHead(200, {
    'Content-Type': 'image/gif',
    'Content-Length': pixel.length,
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  });
  res.end(pixel);
});

/** Track Link Click. */
router.get('/click/:id', async (req, res) => {
  const { id } = req.params;
  const { url } = req.query;

  if (!url) {
    return res.status(400).send('Missing redirect URL parameter (?url=...).');
  }

  // Prevent open redirect attacks — only allow http(s) URLs
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    return res.status(400).send('Invalid redirect URL. Only http and https URLs are allowed.');
  }

  // Only redirect to a link that really was in this email. Otherwise anyone
  // could use this address to send people to any website (spam and phishing
  // like to hide behind a trusted domain).
  let item;
  try {
    const db = await getDb();
    item = await db.prepare('SELECT final_body FROM queue WHERE id = ?').get(id);
    if (item && String(item.final_body || '').includes(encodeURIComponent(url))) {
      await db.prepare('UPDATE queue SET clicks_count = clicks_count + 1 WHERE id = ?').run(id);
    } else {
      item = null;
    }
  } catch (err) {
    logger.error({ err, queueItemId: id }, 'Error registering click on queue item');
    item = null;
  }
  if (!item) return res.status(404).send(page('Link not found', 'This link is not valid.'));

  res.redirect(url);
});

module.exports = router;
