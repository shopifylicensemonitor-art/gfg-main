/**
 * netlify/functions/worker.js — the live site's email worker.
 *
 * Netlify has no always-on server, so without this nothing sent queued
 * emails except a Launch or Retry click: campaigns stalled, follow-ups
 * never went out and replies were never checked. Netlify runs this every
 * minute (schedule in netlify.toml).
 *
 * Needs DATABASE_URL (Postgres): a SQLite file in a serverless function is
 * private to that one instance, so the worker would see an empty database.
 */
const { isSchedulerEnabled } = require('../../lib/schedulerFlag');

exports.handler = async () => {
  if (!isSchedulerEnabled()) {
    return { statusCode: 200, body: JSON.stringify({ skipped: 'scheduler disabled' }) };
  }
  if (!process.env.DATABASE_URL || process.env.USE_SQLITE === 'true') {
    console.warn('Email worker skipped: set DATABASE_URL (Postgres) so the worker and the site share one database.');
    return { statusCode: 200, body: JSON.stringify({ skipped: 'no DATABASE_URL' }) };
  }
  try {
    const { runTick } = require('../../scheduler');
    const result = await runTick();
    return { statusCode: 200, body: JSON.stringify(result) };
  } catch (err) {
    console.error('Email worker failed:', err);
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
};
