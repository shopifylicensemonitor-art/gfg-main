/**
 * lib/unsubscribe.js — signed one-click unsubscribe links (RFC 8058).
 */
const crypto = require('crypto');

function secret() {
  return process.env.UNSUBSCRIBE_SECRET || process.env.JWT_SECRET || 'peak-xender-unsubscribe';
}

/** Token for a queue item id, so links cannot be guessed for other recipients. */
function unsubscribeToken(queueItemId) {
  return crypto.createHmac('sha256', secret()).update(`unsub:${queueItemId}`).digest('hex').slice(0, 32);
}

function verifyUnsubscribeToken(queueItemId, token) {
  const expected = Buffer.from(unsubscribeToken(queueItemId));
  const given = Buffer.from(String(token || ''));
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

/**
 * List-Unsubscribe headers. The mailto goes to the sender's own mailbox; the
 * https link lets Gmail and others unsubscribe in one click. One-Click is only
 * advertised when the link is https, as RFC 8058 requires.
 */
function unsubscribeHeaders(senderEmail, queueItemId, baseUrl) {
  const mailto = `<mailto:${senderEmail}?subject=unsubscribe>`;
  if (!queueItemId || !baseUrl) return { 'List-Unsubscribe': mailto };
  const url = `${String(baseUrl).replace(/\/+$/, '')}/api/track/unsubscribe/${queueItemId}?t=${unsubscribeToken(queueItemId)}`;
  const headers = { 'List-Unsubscribe': `<${url}>, ${mailto}` };
  if (url.startsWith('https://')) headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
  return headers;
}

module.exports = { unsubscribeToken, verifyUnsubscribeToken, unsubscribeHeaders };
