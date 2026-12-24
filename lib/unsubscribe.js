/**
 * lib/unsubscribe.js — opting out, and signed one-click unsubscribe links (RFC 8058).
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

const mailtoLink = (senderEmail) => `mailto:${senderEmail}?subject=unsubscribe`;

/**
 * Where {{unsubscribe_link}} in an email leads: a page of the app when readers
 * can reach it, otherwise an email to the sender that says "unsubscribe" (the
 * inbox check acts on it).
 */
function unsubscribeLink(senderEmail, queueItemId, baseUrl) {
  if (!queueItemId || !baseUrl) return mailtoLink(senderEmail);
  return `${String(baseUrl).replace(/\/+$/, '')}/api/track/unsubscribe/${queueItemId}?t=${unsubscribeToken(queueItemId)}`;
}

/**
 * List-Unsubscribe headers. The mailto goes to the sender's own mailbox; the
 * https link lets Gmail and others unsubscribe in one click. One-Click is only
 * advertised when the link is https, as RFC 8058 requires.
 */
function unsubscribeHeaders(senderEmail, queueItemId, baseUrl) {
  const mailto = `<${mailtoLink(senderEmail)}>`;
  if (!queueItemId || !baseUrl) return { 'List-Unsubscribe': mailto };
  const url = unsubscribeLink(senderEmail, queueItemId, baseUrl);
  const headers = { 'List-Unsubscribe': `<${url}>, ${mailto}` };
  if (url.startsWith('https://')) headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
  return headers;
}

/**
 * Someone wants no more emails from this customer: nothing that is waiting goes
 * out to them, and later campaigns leave them out. Opt-outs are per customer,
 * so other customers' emails to them are not affected.
 */
async function optOut(db, userId, address, source) {
  const email = String(address).toLowerCase();
  await db.prepare(`INSERT INTO suppressions (user_id, email, source) VALUES (?, ?, ?)
    ON CONFLICT (user_id, email) DO NOTHING`).run(userId, email, source);
  await db.prepare(`UPDATE campaign_recipients SET status = 'unsubscribed'
    WHERE LOWER(recipient_email) = ? AND campaign_id IN (SELECT id FROM campaigns WHERE user_id = ?)`).run(email, userId);
  await db.prepare("DELETE FROM queue WHERE LOWER(recipient_email) = ? AND status = 'pending' AND user_id = ?").run(email, userId);
  return email;
}

module.exports = { unsubscribeToken, verifyUnsubscribeToken, unsubscribeLink, unsubscribeHeaders, optOut };
