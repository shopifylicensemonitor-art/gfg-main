/**
 * lib/limits.js — what each account may use.
 *
 * Defaults come from the environment (PLAN_MAX_MAILBOXES, PLAN_MAX_CONTACTS,
 * PLAN_MAX_DAILY_SENDS); a platform admin can set different numbers for one
 * account (users.max_*). Plans and billing can later set these columns.
 */

const DEFAULTS = { mailboxes: 10, contacts: 50000, dailySends: 2000 };

function envInt(name, fallback) {
  const n = parseInt(process.env[name], 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** Limits for a users row. */
function limitsFor(user = {}) {
  const pick = (own, envName, fallback) => (Number.isInteger(own) && own >= 0 ? own : envInt(envName, fallback));
  return {
    mailboxes: pick(user.max_mailboxes, 'PLAN_MAX_MAILBOXES', DEFAULTS.mailboxes),
    contacts: pick(user.max_contacts, 'PLAN_MAX_CONTACTS', DEFAULTS.contacts),
    dailySends: pick(user.max_daily_sends, 'PLAN_MAX_DAILY_SENDS', DEFAULTS.dailySends),
  };
}

async function loadLimits(db, userId) {
  const user = await db.prepare('SELECT max_mailboxes, max_contacts, max_daily_sends FROM users WHERE id = ?').get(userId);
  return limitsFor(user || {});
}

/** What the account uses now. */
async function usageFor(db, userId) {
  const n = async (sql) => Number(((await db.prepare(sql).get(userId)) || {}).n) || 0;
  return {
    mailboxes: await n('SELECT COUNT(*) AS n FROM accounts WHERE user_id = ?'),
    contacts: await n('SELECT COUNT(*) AS n FROM contacts WHERE user_id = ?'),
    sentToday: await n('SELECT COALESCE(SUM(daily_sent), 0) AS n FROM accounts WHERE user_id = ?'),
  };
}

/** Room left for `adding` more contacts: { ok, room, limit }. */
async function contactRoom(db, userId, adding) {
  const limits = await loadLimits(db, userId);
  const { contacts } = await usageFor(db, userId);
  const room = Math.max(0, limits.contacts - contacts);
  return { ok: adding <= room, room, limit: limits.contacts };
}

module.exports = { limitsFor, loadLimits, usageFor, contactRoom, DEFAULTS };
