/**
 * lib/mailbox.js — the addresses a mailbox can send from, and whether it still
 * works.
 *
 * A Gmail mailbox can have more addresses under Settings, "Send mail as". Only
 * the ones Gmail itself calls verified can be chosen here, and nobody types a
 * From address: that would let one person write in another's name.
 */
const { google } = require('./google');
const { mailboxProblem } = require('./dashboard');
const { recordEvent } = require('./events');
const { parseTime } = require('./sendPacing');
const logger = require('../logger');

const lower = (value) => String(value || '').trim().toLowerCase();
const cleanName = (value) => String(value || '').replace(/["\r\n\\]/g, '').trim();

/** The mailbox's other verified addresses, as saved: [{ email, name, reply_to, is_default }]. */
function aliasesOf(account) {
  try {
    const list = JSON.parse((account && account.aliases) || '[]');
    return Array.isArray(list) ? list.filter((a) => a && a.email) : [];
  } catch (_) {
    return [];
  }
}

/** True when this address belongs to the mailbox: its own, or one of its aliases. */
const ownsAddress = (account, address) => lower(account.email) === lower(address) || aliasesOf(account).some((a) => a.email === lower(address));

/**
 * What an email goes out as: { email, name, from, replyTo }. `address` picks
 * one of the mailbox's own addresses for this email only; anything else falls
 * back to the choice made for the mailbox. replyTo is null when answers simply
 * go back to the address it came from.
 */
function senderOf(account, address) {
  const main = { email: account.email, name: '', reply_to: '' };
  const find = (wanted) => (lower(wanted) === lower(account.email) ? main : aliasesOf(account).find((a) => a.email === lower(wanted)));
  const chosen = (address && find(address)) || find(account.send_as) || main;
  const name = cleanName(account.display_name || chosen.name);
  const replyTo = account.reply_to || chosen.reply_to;
  return {
    email: chosen.email,
    name,
    from: name ? `"${name}" <${chosen.email}>` : chosen.email,
    replyTo: replyTo && lower(replyTo) !== lower(chosen.email) ? replyTo : null,
  };
}

async function gmailFor(account) {
  const { ensureFreshToken, getOAuth2Client } = require('../routes/accounts');
  const oauth2 = getOAuth2Client();
  oauth2.setCredentials({ access_token: await ensureFreshToken(account) });
  return google.gmail({ version: 'v1', auth: oauth2 });
}

/** Ask Gmail which addresses this mailbox may send from. gmail.readonly is enough for this. */
async function readAliases(gmail) {
  const { data } = await gmail.users.settings.sendAs.list({ userId: 'me' });
  return (data.sendAs || [])
    // The mailbox's own address has no verificationStatus: it never needed any.
    .filter((s) => s && s.sendAsEmail && !s.isPrimary && s.verificationStatus === 'accepted')
    .map((s) => ({ email: lower(s.sendAsEmail), name: cleanName(s.displayName), reply_to: lower(s.replyToAddress), is_default: Boolean(s.isDefault) }))
    .slice(0, 100);
}

/** Look the addresses up and save them. Returns the list. */
async function refreshAliases(db, account, gmail) {
  const aliases = await readAliases(gmail || await gmailFor(account));
  await db.prepare('UPDATE accounts SET aliases = ? WHERE id = ?').run(JSON.stringify(aliases), account.id);
  return aliases;
}

/**
 * A mailbox was just connected: fetch its addresses, and for a new one start
 * with the address and name Gmail itself uses by default. Never fails the
 * connection.
 */
async function adoptGmailSetup(db, accountId, gmail, { isNew }) {
  try {
    const account = await db.prepare('SELECT * FROM accounts WHERE id = ?').get(accountId);
    const aliases = await refreshAliases(db, account, gmail);
    const preset = isNew && aliases.find((a) => a.is_default);
    if (preset) await db.prepare('UPDATE accounts SET send_as = ? WHERE id = ?').run(preset.email, accountId);
  } catch (err) {
    logger.warn({ err: err.message, accountId }, 'Could not read the addresses of a new mailbox');
  }
}

// ---------------------------------------------------------------------------
// Does it still work?
// ---------------------------------------------------------------------------

const CHECK_EVERY_MS = 6 * 3600 * 1000;
const RETRY_MS = 30 * 60 * 1000;
const AT_ONCE = 5;

/** What signs in, for real: Google's keys, or the mail server's password. Throws when it doesn't work. */
async function trySignIn(account) {
  if (account.type === 'smtp') {
    const { createSmtpTransport } = require('../routes/accounts');
    const transport = createSmtpTransport(account, { fresh: true });
    try {
      await transport.verify();
    } finally {
      transport.close();
    }
    return null;
  }
  const gmail = await gmailFor(account);
  await gmail.users.getProfile({ userId: 'me' });
  return gmail;
}

/**
 * Check one mailbox and save the outcome in check_problem:
 *   signin     — it can't sign in any more. Its emails wait until it's connected again.
 *   connection — its mail server didn't answer twice in a row
 *   alias      — the address you chose to send from is gone from Gmail
 *   null       — it works
 * One failed connection says nothing about the mailbox, so that is tried again.
 */
async function checkMailbox(db, account, now = Date.now()) {
  let problem = null;
  let failures = 0;
  try {
    const gmail = await trySignIn(account);
    // Addresses are only looked up again where the owner already had them looked up.
    if (gmail && account.aliases) {
      try {
        const aliases = await refreshAliases(db, account, gmail);
        if (account.send_as && lower(account.send_as) !== lower(account.email) && !aliases.some((a) => a.email === lower(account.send_as))) problem = 'alias';
      } catch (err) {
        logger.warn({ err: err.message, accountId: account.id }, 'Could not look up a mailbox’s addresses');
        problem = account.check_problem === 'alias' ? 'alias' : null;
      }
    }
  } catch (err) {
    if (mailboxProblem(err.message) === 'signin' || err.code === 'EAUTH') {
      problem = 'signin';
    } else {
      failures = (Number(account.check_failures) || 0) + 1;
      // What we knew stays true until a check gets through.
      problem = account.check_problem || (failures > 1 ? 'connection' : null);
    }
  }
  const at = new Date(now).toISOString();
  await db.prepare('UPDATE accounts SET checked_at = ?, check_problem = ?, check_failures = ? WHERE id = ?').run(at, problem, failures, account.id);
  if (problem === 'signin' && account.check_problem !== 'signin') await recordEvent(db, account.user_id, 'mailbox.disconnected', account.email);
  return { checked_at: at, problem, failures };
}

/** Check the mailboxes whose turn it is: every six hours, sooner after a failed connection. */
async function checkDueMailboxes(db, now = Date.now()) {
  const rows = await db.prepare(`SELECT a.* FROM accounts a JOIN users u ON u.id = a.user_id WHERE COALESCE(u.status, 'active') = 'active' ORDER BY COALESCE(a.checked_at, ''), a.id`).all();
  const due = rows.filter((a) => {
    const last = parseTime(a.checked_at);
    return last === null || now - last >= (Number(a.check_failures) ? RETRY_MS : CHECK_EVERY_MS);
  }).slice(0, AT_ONCE);
  const results = await Promise.all(due.map((a) => checkMailbox(db, a, now).catch((err) => {
    logger.warn({ err: err.message, accountId: a.id }, 'Mailbox check failed');
    return null;
  })));
  return { checked: due.length, problems: results.filter((r) => r && r.problem).length };
}

module.exports = { aliasesOf, ownsAddress, senderOf, gmailFor, refreshAliases, adoptGmailSetup, checkMailbox, checkDueMailboxes };
