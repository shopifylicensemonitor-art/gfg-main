/**
 * lib/bounces.js — addresses that sent an email back because they don't exist.
 * They count as invalid in every list from then on. A full mailbox or a server
 * that refused one email is not that, so those are left alone.
 */
const MONTHS_KEPT_MS = 180 * 24 * 3600 * 1000;
const REASON = 'An email to it came back: this address doesn’t exist';

/** What a mail server says when there is nobody at that address. */
const NO_SUCH_ADDRESS = /\b5\.1\.(1|2|3|10)\b|\b5\.2\.1\b|(no such|unknown) (user|recipient|mailbox)|(user|recipient|mailbox|address|account)\b[^.]{0,60}(unknown|not found|couldn.t be found|does(n.t| not) exist)|domain [^ ]{3,80} couldn.t be found/i;
const NOT_PERMANENT = /\b4\.\d{1,3}\.\d{1,3}\b|\b5\.2\.2\b|\b5\.7\.\d+\b|over ?quota|mailbox (is )?full/i;
const saysNoSuchAddress = (text) => NO_SUCH_ADDRESS.test(String(text || '')) && !NOT_PERMANENT.test(String(text || ''));

/**
 * The addresses a bounce message says don't exist. `report` is its
 * machine-readable part (RFC 3464), `failed` the X-Failed-Recipients header
 * and `text` what people read.
 */
function addressesIn({ report = '', failed = '', text = '' }) {
  const found = new Set();
  for (const block of report.split(/\r?\n\s*\r?\n/)) {
    const to = /^(?:Final|Original)-Recipient:\s*[^;\r\n]*;\s*<?([^\s<>;]+@[^\s<>;]+)>?/im.exec(block);
    if (!to || !/^Action:\s*failed/im.test(block)) continue;
    // The code decides; the server's own words only when it gives a vague one.
    const code = (/^Status:\s*(\d\.\d+\.\d+)/im.exec(block) || [])[1] || '';
    const words = (/^Diagnostic-Code:([\s\S]*)/im.exec(block) || [])[1] || '';
    if (saysNoSuchAddress(`${code} ${words}`)) found.add(to[1].toLowerCase());
  }
  if (!report && failed && saysNoSuchAddress(text)) {
    for (const to of failed.split(',')) if (to.includes('@')) found.add(to.trim().toLowerCase());
  }
  return [...found];
}

/** Remember it, mark it invalid in every list, and stop what still waits for it. */
async function recordBounce(db, userId, address, { messageId = null } = {}) {
  const email = String(address).toLowerCase();
  const now = new Date().toISOString();
  const campaigns = 'SELECT id FROM campaigns WHERE user_id = ?';
  await db.transaction(async (tx) => {
    await tx.prepare(`INSERT INTO bounces (user_id, email, message_id, created_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (user_id, email) DO UPDATE SET message_id = excluded.message_id, created_at = excluded.created_at`).run(userId, email, messageId, now);
    await tx.prepare("UPDATE contacts SET verify_status = 'invalid', verify_reason = ?, verified_at = ? WHERE user_id = ? AND LOWER(email) = ?").run(REASON, now, userId, email);
    await tx.prepare("DELETE FROM queue WHERE user_id = ? AND LOWER(recipient_email) = ? AND status = 'pending'").run(userId, email);
    await tx.prepare("UPDATE queue SET error = ? WHERE user_id = ? AND LOWER(recipient_email) = ? AND status = 'sent'").run(REASON, userId, email);
    await tx.prepare(`UPDATE campaign_recipients SET status = 'bounced' WHERE LOWER(recipient_email) = ? AND status IN ('active', 'completed') AND campaign_id IN (${campaigns})`).run(email, userId);
  })();
}

/** Every address of this customer that bounced in the last six months. After that it gets another chance. */
async function bouncedAddresses(db, userId, now = Date.now()) {
  const rows = await db.prepare('SELECT email FROM bounces WHERE user_id = ? AND created_at >= ?').all(userId, new Date(now - MONTHS_KEPT_MS).toISOString());
  return new Set(rows.map((r) => r.email));
}

/** Somebody wrote from it, so it exists after all. */
const forgetBounce = (db, userId, address) => db.prepare('DELETE FROM bounces WHERE user_id = ? AND email = ?').run(userId, String(address).toLowerCase());

module.exports = { REASON, saysNoSuchAddress, addressesIn, recordBounce, bouncedAddresses, forgetBounce };
