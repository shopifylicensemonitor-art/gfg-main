/**
 * lib/testSend.js — "Send me a test" for campaigns and templates.
 *
 * A test goes through one of your own mailboxes to one address, with the subject
 * marked [Test]. To someone else it's limited to a few a day and never to a
 * person who opted out, so it can't be used to get around a campaign's limits.
 * Placeholders are filled from a sample contact.
 */

const { personalise, parseFields } = require('./personalise');
const { unsubscribeLink } = require('./unsubscribe');
const { checkSyntax } = require('./emailVerify');
const { recordEvent } = require('./events');
const { parseTime } = require('./sendPacing');
const { aliasesOf, senderOf } = require('./mailbox');

const TO_OTHERS_A_DAY = 20;
const refused = (message) => Object.assign(new Error(message), { status: 400 });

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
  const allowed = new Set([String(req.user.email || '').toLowerCase(), ...mailboxes.flatMap((a) => [String(a.email).toLowerCase(), ...aliasesOf(a).map((x) => x.email)])]);
  const target = String(to || req.user.email || '').trim().toLowerCase();
  if (!allowed.has(target)) {
    if (checkSyntax(target)) throw refused('That isn’t a complete email address.');
    if (await db.prepare('SELECT email FROM suppressions WHERE user_id = ? AND email = ?').get(userId, target)) {
      throw refused(`${target} asked not to be emailed. Choose another address.`);
    }
    const since = Date.now() - 24 * 3600 * 1000;
    const recent = await db.prepare("SELECT created_at FROM account_events WHERE user_id = ? AND type = 'test.sent' ORDER BY id DESC LIMIT ?").all(userId, TO_OTHERS_A_DAY);
    if (recent.length === TO_OTHERS_A_DAY && recent.every((e) => (parseTime(e.created_at) || 0) > since)) {
      throw refused(`You can send ${TO_OTHERS_A_DAY} tests a day to other people. Send this one to yourself, or try again tomorrow.`);
    }
    await recordEvent(db, userId, 'test.sent', target);
  }
  return { account, to: target };
}

async function sendTest(account, { to, subject, html, fields }) {
  const { sendViaAccount } = require('../routes/accounts');
  const details = { ...parseFields(fields), unsubscribe_link: unsubscribeLink(account.email) };
  const finalSubject = `[Test] ${personalise(subject || '(no subject)', to, details, account.display_name)}`;
  const finalHtml = personalise(html || '', to, details, account.display_name);
  await sendViaAccount(account, { to, subject: finalSubject, html: finalHtml });
  return { to, from: senderOf(account).email, subject: finalSubject };
}

module.exports = { resolveTestTarget, sendTest };
