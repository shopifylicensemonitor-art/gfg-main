/**
 * lib/incoming.js — reading replies from mailboxes that aren't Gmail (IMAP).
 *
 * It only reads. Folders are opened read-only, so nothing in the mailbox
 * changes, not even "unread". For new messages it gets the headers (who, when,
 * which email it answers) and opens only those that are about your contacts.
 */
const dns = require('node:dns').promises;
const net = require('node:net');
const { decrypt } = require('./secrets');
const { isPrivateAddress } = require('./safeUrl');

const DAYS_BACK = 30; // the first time
const MOST_AT_ONCE = 300; // the rest follows in the next check
const MOST_TEXT = 500_000;
const TIME_FOR_ONE = 10_000; // the live site has 30 seconds for all its work

const FIXED = {
  'smtpout.secureserver.net': 'imap.secureserver.net',
  'smtp.office365.com': 'outlook.office365.com',
  'smtp-mail.outlook.com': 'outlook.office365.com',
};
/** They only send: there is no inbox behind them. */
const ONLY_SEND = /(^|\.)(amazonaws\.com|sendgrid\.net|mailgun\.org|postmarkapp\.com|mandrillapp\.com|smtp2go\.com|mailjet\.com|sparkpostmail\.com|brevo\.com|sendinblue\.com|resend\.com)$/;

/** Where the incoming server probably is, going by the outgoing one. Best guess first. */
function guessHosts(smtpHost) {
  const host = String(smtpHost || '').trim().toLowerCase();
  if (!host || ONLY_SEND.test(host)) return [];
  if (FIXED[host]) return [FIXED[host]];
  if (net.isIP(host)) return [host];
  const rest = host.split('.').slice(1).join('.');
  if (rest.split('.').length < 2) return [host, `imap.${host}`];
  return [...new Set(host.startsWith('smtp') ? [host.replace(/^smtp/, 'imap'), `mail.${rest}`, host] : [host, `imap.${rest}`])];
}

/** How to get into this mailbox. Its own name and password are only saved when they differ from the ones for sending. */
const settingsOf = (account) => ({
  host: account.imap_host,
  port: Number(account.imap_port) || 993,
  user: account.imap_user || account.smtp_user,
  pass: decrypt(account.imap_pass) || decrypt(account.smtp_pass),
});

const receives = (account) => account.type !== 'smtp' || Boolean(account.imap_host);

/** Opens the mailbox, runs `work` and closes it. Gives up after a while, whatever the server does. */
async function withMailbox({ host, port, user, pass }, work, time = TIME_FOR_ONE) {
  const local = /^(127\.0\.0\.1|localhost|::1)$/.test(host);
  if (process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NODE_ENV === 'production') {
    const found = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
    if (found.some((a) => isPrivateAddress(a.address))) throw Object.assign(new Error('Private address'), { code: 'ENOTFOUND' });
  }
  const { ImapFlow } = require('imapflow'); // takes a moment to load, so only when it's needed
  const secure = port === 993;
  const client = new ImapFlow({
    host, port, secure, auth: { user, pass }, logger: false, disableAutoIdle: true,
    // A password never goes over a line others can read.
    ...(!secure && !local && { doSTARTTLS: true }),
    connectionTimeout: Math.min(time, 8000), greetingTimeout: Math.min(time, 8000), socketTimeout: time,
  });
  client.on('error', () => {}); // the call that was waiting fails too, and that one is reported
  let timer;
  try {
    return await Promise.race([
      (async () => { await client.connect(); return work(client); })(),
      new Promise((_, fail) => { timer = setTimeout(() => fail(Object.assign(new Error('The mail server took too long.'), { code: 'ETIMEDOUT' })), time); }),
    ]);
  } finally {
    clearTimeout(timer);
    client.close();
  }
}

/** 'signin' when the server refuses the name or password, otherwise 'connection'. */
const incomingProblem = (err) => (err && (err.authenticationFailed || err.serverResponseCode === 'AUTHENTICATIONFAILED') || /Locked with a different/.test(String(err && err.message)) ? 'signin' : 'connection');

function explainIncoming(err) {
  if (incomingProblem(err) === 'signin') return 'The incoming server refused the username or password. Some providers want an app password, or have IMAP switched off until you allow it in their settings.';
  if (/ENOTFOUND|EAI_AGAIN/.test(String(err && err.code))) return 'There is no incoming server with that name. Check it with your email provider.';
  if (/STARTTLS/i.test(String(err && err.message))) return 'That server doesn’t offer a safe connection. Try port 993.';
  return 'The incoming server didn’t answer. Check its name and port. The usual port is 993.';
}

const tryIncoming = (settings) => withMailbox(settings, async (client) => { await client.mailboxOpen('INBOX', { readOnly: true }); }, 7000);

/** The first of the likely servers that lets us in, or null. */
async function findIncoming(smtpHost, login, tryOne = tryIncoming) {
  const tries = await Promise.all(guessHosts(smtpHost).map(async (host) => {
    try {
      await tryOne({ host, port: 993, ...login });
      return { host, port: 993 };
    } catch (_) {
      return null;
    }
  }));
  return tries.find(Boolean) || null;
}

/** Header lines as [{ name, value }], with continued lines put together. */
function readHeaders(buffer) {
  return String(buffer || '').replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/).map((line) => /^([^\s:]+):\s*(.*)$/.exec(line)).filter(Boolean)
    .map(([, name, value]) => ({ name, value }));
}

/** The parts worth reading: the text, the design and a bounce's report. Not the attachments. */
function partsToRead(node, found = {}) {
  if (!node) return found;
  const type = String(node.type || '').toLowerCase();
  if (/^(text\/plain|text\/html|message\/delivery-status)$/.test(type) && node.disposition !== 'attachment' && !found[type]) found[type] = node.part || '1';
  if (type !== 'message/rfc822') (node.childNodes || []).forEach((child) => partsToRead(child, found));
  return found;
}

async function readPart(client, uid, part) {
  const { content } = await client.download(String(uid), part, { uid: true, maxBytes: MOST_TEXT });
  if (!content) return '';
  const chunks = [];
  for await (const chunk of content) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('base64url');
}

/**
 * New messages, in the same form Gmail gives them. `wanted(headers)` says which
 * ones to open. Returns { messages, skipped, state }; save `state` once the
 * messages are dealt with, and give it back the next time.
 */
async function newMessages(settings, { state = {}, wanted, idFor }) {
  return withMailbox(settings, async (client) => {
    const folders = ['INBOX', ...(await client.list()).filter((f) => f.specialUse === '\\Junk').map((f) => f.path)];
    const next = {};
    const messages = [];
    let skipped = 0;
    for (const folder of folders) {
      let box;
      try {
        box = await client.mailboxOpen(folder, { readOnly: true });
      } catch (err) {
        if (folder === 'INBOX') throw err;
        if (state[folder]) next[folder] = state[folder];
        continue; // the inbox itself still counts
      }
      const validity = String(box.uidValidity);
      const last = state[folder] && state[folder][0] === validity ? Number(state[folder][1]) : 0;
      const query = last ? { uid: `${last + 1}:*` } : { since: new Date(Date.now() - DAYS_BACK * 24 * 3600 * 1000) };
      // "5:*" also gives the last message when there is nothing newer.
      const uids = box.exists ? ((await client.search(query, { uid: true })) || []).filter((uid) => uid > last).sort((a, b) => a - b).slice(0, MOST_AT_ONCE) : [];
      next[folder] = [validity, uids.length ? uids.at(-1) : last || Math.max(0, Number(box.uidNext || 1) - 1)];
      if (uids.length === 0) continue;
      for (const m of await client.fetchAll(uids, { uid: true, envelope: true, internalDate: true, bodyStructure: true, headers: true }, { uid: true })) {
        const headers = readHeaders(m.headers).filter((h) => !/^subject$/i.test(h.name));
        headers.push({ name: 'Subject', value: (m.envelope && m.envelope.subject) || '' }); // with its accents readable
        if (!(await wanted(headers))) { skipped += 1; continue; }
        const parts = [];
        for (const [mimeType, part] of Object.entries(partsToRead(m.bodyStructure))) parts.push({ mimeType, body: { data: await readPart(client, m.uid, part) } });
        const messageId = (m.envelope && m.envelope.messageId) || `${settings.user}:${folder}:${validity}:${m.uid}`;
        messages.push({ id: idFor(messageId), threadId: null, internalDate: new Date(m.internalDate || Date.now()).getTime(), payload: { mimeType: 'multipart/mixed', headers, parts } });
      }
    }
    return { messages, skipped, state: next };
  });
}

module.exports = { guessHosts, settingsOf, receives, incomingProblem, explainIncoming, tryIncoming, findIncoming, newMessages };
