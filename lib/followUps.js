/**
 * lib/followUps.js — helpers for threaded follow-up emails.
 */

/**
 * Subject for a follow-up: its own subject when it has one, otherwise
 * "Re: <previous subject>" so it lands in the same conversation.
 */
function followUpSubject(ownSubject, previousSubject, isFollowUp) {
  const own = String(ownSubject || '').trim();
  if (own || !isFollowUp) return own;
  const prev = String(previousSubject || '').trim();
  if (!prev) return '';
  return /^re:/i.test(prev) ? prev : `Re: ${prev}`;
}

/** In-Reply-To / References so mail apps thread the follow-up under the first email. */
function threadHeaders(inReplyTo) {
  return inReplyTo ? { 'In-Reply-To': inReplyTo, References: inReplyTo } : {};
}

/** Days (from the form) to the delay_seconds the server stores; at least one hour. */
function daysToSeconds(days) {
  const d = Number(days);
  return Math.max(3600, Math.round((Number.isFinite(d) ? d : 1) * 86400));
}

/**
 * A prospect replied: mark them 'replied' in every campaign of this account
 * where they are still active, and cancel their pending follow-ups. Another
 * account emailing the same person is not affected. Returns the campaign ids.
 */
async function stopFollowUpsForReply(db, senderEmail, userId) {
  const email = String(senderEmail || '').trim().toLowerCase();
  if (!email || !userId) return [];
  const rows = await db.prepare(
    `SELECT r.campaign_id FROM campaign_recipients r JOIN campaigns c ON c.id = r.campaign_id
     WHERE LOWER(r.recipient_email) = ? AND r.status = 'active' AND c.user_id = ?`
  ).all(email, userId);
  for (const row of rows) {
    await db.prepare(
      "UPDATE campaign_recipients SET status = 'replied' WHERE campaign_id = ? AND LOWER(recipient_email) = ?"
    ).run(row.campaign_id, email);
    await db.prepare(
      "DELETE FROM queue WHERE campaign_id = ? AND LOWER(recipient_email) = ? AND status = 'pending'"
    ).run(row.campaign_id, email);
  }
  return rows.map((r) => r.campaign_id);
}

module.exports = { followUpSubject, threadHeaders, daysToSeconds, stopFollowUpsForReply };
