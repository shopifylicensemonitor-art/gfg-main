/**
 * lib/testSend.js — "Send me a test" for campaigns and templates.
 *
 * A test goes through one of your own mailboxes, only to your sign-in address
 * or one of your mailboxes (so it can't be used to email strangers), with the
 * subject marked [Test]. Placeholders are filled from a sample contact.
 */

const { personalise, parseFields } = require('./personalise');
const { unsubscribeLink } = require('./unsubscribe');

async function resolveTestTarget(db, req, { accountId, to }) {
  const userId = req.user.id;
  const mailboxes = await db.prepare("SELECT * FROM accounts WHERE user_id = ? AND status = 'active' ORDER BY id").all(userId);
  if (mailboxes.length === 0) {
    const e = new Error('Connect a mailbox first.');
    e.status = 400;
    throw e;
  }
  const account = accountId ? mailboxes.find((a) => a.id === Number(accountId)) : mailboxes[0];
  if (!account) {
    const e = new Error('Pick one of your active mailboxes.');
    e.status = 400;
    throw e;
  }
  const allowed = new Set([String(req.user.email || '').toLowerCase(), ...mailboxes.map((a) => String(a.email).toLowerCase())]);
  const target = String(to || req.user.email || '').trim().toLowerCase();
  if (!allowed.has(target)) {
    const e = new Error('Tests go to your own address or one of your mailboxes.');
    e.status = 400;
    throw e;
  }
  return { account, to: target };
}

async function sendTest(account, { to, subject, html, fields }) {
  const { sendViaAccount } = require('../routes/accounts');
  const details = { ...parseFields(fields), unsubscribe_link: unsubscribeLink(account.email) };
  const finalSubject = `[Test] ${personalise(subject || '(no subject)', to, details, account.display_name)}`;
  const finalHtml = personalise(html || '', to, details, account.display_name);
  await sendViaAccount(account, { to, subject: finalSubject, html: finalHtml });
  return { to, from: account.email, subject: finalSubject };
}

module.exports = { resolveTestTarget, sendTest };
