/**
 * lib/events.js — each account's activity history: sign-ins, mailboxes
 * connected or removed, campaigns launched or deleted, settings changed.
 * Shown to the account owner; a failed write never breaks the action.
 */
async function recordEvent(db, userId, type, detail = '') {
  if (!userId) return;
  try {
    await db.prepare('INSERT INTO account_events (user_id, type, detail) VALUES (?, ?, ?)')
      .run(userId, String(type).slice(0, 60), String(detail || '').slice(0, 500));
  } catch (err) {
    console.warn('Could not record account event:', err.message);
  }
}

module.exports = { recordEvent };
