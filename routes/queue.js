/**
 * routes/queue.js — Queue monitoring and activity logs.
 *
 * Endpoints:
 *   GET /api/queue/:campaignId       → Queue items for a campaign
 *   GET /api/queue/:campaignId/stats → Aggregate stats
 *   GET /api/queue/logs/recent       → Recent send logs
 */

const express = require('express');
const router = express.Router();
const { getDb } = require('../db');
const { isSchedulerEnabled } = require('../lib/schedulerFlag');
const { ownerId, requireOwned } = require('../lib/ownership');
const { withoutTracking } = require('../lib/tracking');
const { explainSmtpError } = require('../lib/smtpConfig');
const { isoOrNull } = require('../lib/dashboard');

// /:campaignId routes work only on the signed-in user's campaigns.
router.param('campaignId', requireOwned('campaigns', { notFound: 'Campaign not found.' }));

/** Get recent logs across all campaigns. */
router.get('/logs/recent', async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit) || 50, 500);
  try {
    const db = await getDb();
    const logs = await db.prepare(`
      SELECT l.*, a.email as sender_email, c.name as campaign_name,
             q.final_subject, q.final_body
      FROM logs l
      LEFT JOIN accounts a ON l.account_id = a.id
      LEFT JOIN campaigns c ON l.campaign_id = c.id
      LEFT JOIN queue q ON q.id = COALESCE(
        l.queue_id,
        (SELECT id FROM queue WHERE campaign_id = l.campaign_id AND recipient_email = l.recipient_email LIMIT 1)
      )
      WHERE l.user_id = ?
      ORDER BY l.created_at DESC
      LIMIT ?
    `).all(ownerId(req), limit);
    res.json(logs.map((l) => ({
      ...l,
      created_at: isoOrNull(l.created_at),
      reason: ['failed', 'retry', 'error'].includes(l.status) ? explainSmtpError(String(l.message || '').replace(/^Attempt \d+ failed: ([\s\S]*)\. Retrying at \S+$/, '$1')) || null : null,
      final_body: withoutTracking(l.final_body),
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Get queue diagnostics for the current system. */
router.get('/diagnostics', async (req, res) => {
  try {
    const db = await getDb();
    const userId = ownerId(req);
    const summary = await db.prepare(`
      SELECT
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
        SUM(CASE WHEN status = 'sending' THEN 1 ELSE 0 END) AS sending,
        SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed
      FROM queue
      WHERE user_id = ?
    `).get(userId);

    const recentFailures = await db.prepare(`
      SELECT q.id, q.campaign_id, q.recipient_email, q.error, q.status,
             COALESCE(q.sent_at, q.scheduled_at) AS updated_at,
             c.name AS campaign_name
      FROM queue q
      LEFT JOIN campaigns c ON c.id = q.campaign_id
      WHERE q.status = 'failed' AND q.user_id = ?
      ORDER BY q.id DESC
      LIMIT 10
    `).all(userId);

    res.json({
      summary: {
        pending: Number(summary?.pending) || 0,
        sending: Number(summary?.sending) || 0,
        sent: Number(summary?.sent) || 0,
        failed: Number(summary?.failed) || 0,
      },
      recentFailures,
      schedulerEnabled: isSchedulerEnabled(),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Get queue items for a specific campaign. */
router.get('/:campaignId', async (req, res) => {
  const status = req.query.status; // optional filter
  try {
    const db = await getDb();
    let sql = 'SELECT * FROM queue WHERE campaign_id = ?';
    const params = [req.params.campaignId];

    if (status) {
      sql += ' AND status = ?';
      params.push(status);
    }

    sql += ' ORDER BY id';
    const items = await db.prepare(sql).all(...params);
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Get aggregate stats for a campaign's queue. */
router.get('/:campaignId/stats', async (req, res) => {
  try {
    const db = await getDb();
    const stats = await db.prepare(`
      SELECT
        COUNT(*)                                          as total,
        SUM(CASE WHEN status = 'pending'  THEN 1 ELSE 0 END) as pending,
        SUM(CASE WHEN status = 'sent'     THEN 1 ELSE 0 END) as sent,
        SUM(CASE WHEN status = 'failed'   THEN 1 ELSE 0 END) as failed,
        SUM(CASE WHEN status = 'sending'  THEN 1 ELSE 0 END) as sending
      FROM queue
      WHERE campaign_id = ?
    `).get(req.params.campaignId);
    const s = stats || {};
    res.json({
      total: Number(s.total) || 0,
      pending: Number(s.pending) || 0,
      sent: Number(s.sent) || 0,
      failed: Number(s.failed) || 0,
      sending: Number(s.sending) || 0,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
