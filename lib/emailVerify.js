/**
 * lib/emailVerify.js — Email address verification without sending anything.
 *
 * Checks, in order:
 *   1. Syntax (length limits, allowed characters, dots)
 *   2. Disposable / throwaway domains
 *   3. Role addresses (info@, support@, noreply@ …)
 *   4. Gmail's own rules for names
 *   5. Common domain typos (gmial.com → gmail.com)
 *   6. DNS: the domain must publish MX records (only an A record is risky)
 *
 * It deliberately does NOT open SMTP connections to "ping" mailboxes:
 * that is unreliable (catch-all servers, greylisting) and gets the
 * server's IP put on blocklists.
 *
 * Result status:
 *   valid   — passes every check
 *   risky   — deliverable domain, but role address / typo / DNS lookup failed
 *   invalid — bad syntax, disposable domain, or the domain cannot receive mail
 */

const dns = require('dns').promises;

const DISPOSABLE_DOMAINS = new Set([
  '10minutemail.com', '10minutemail.net', '20minutemail.com', '33mail.com', 'anonaddy.me',
  'burnermail.io', 'byom.de', 'discard.email', 'dispostable.com', 'dropmail.me',
  'emailondeck.com', 'fakeinbox.com', 'fakemail.net', 'getairmail.com', 'getnada.com',
  'guerrillamail.biz', 'guerrillamail.com', 'guerrillamail.de', 'guerrillamail.info',
  'guerrillamail.net', 'guerrillamail.org', 'guerrillamailblock.com', 'harakirimail.com',
  'inboxbear.com', 'incognitomail.org', 'jetable.org', 'mail-temp.com', 'mailcatch.com',
  'maildrop.cc', 'mailinator.com', 'mailinator.net', 'mailinator2.com', 'mailnesia.com',
  'mailpoof.com', 'mailsac.com', 'mailtemp.info', 'mintemail.com', 'moakt.com',
  'mohmal.com', 'mytemp.email', 'mytrashmail.com', 'nada.email', 'sharklasers.com',
  'spam4.me', 'spambox.us', 'spamgourmet.com', 'spamex.com', 'temp-mail.io',
  'temp-mail.org', 'tempail.com', 'tempinbox.com', 'tempmail.com', 'tempmail.net',
  'tempmailo.com', 'tempr.email', 'throwawaymail.com', 'trash-mail.com', 'trashmail.com',
  'trashmail.de', 'trashmail.net', 'yopmail.com', 'yopmail.fr', 'yopmail.net',
  'emailfake.com', 'fakemailgenerator.com', 'crazymailing.com', 'tmail.ws', 'tmpmail.org',
  'tmpmail.net', 'linshiyouxiang.net', 'mvrht.net', 'grr.la', 'pokemail.net',
]);

const ROLE_LOCAL_PARTS = new Set([
  'abuse', 'admin', 'administrator', 'billing', 'compliance', 'contact', 'customerservice',
  'do-not-reply', 'donotreply', 'enquiries', 'enquiry', 'hello', 'help', 'hostmaster',
  'hr', 'info', 'jobs', 'legal', 'mail', 'mailer-daemon', 'marketing', 'media',
  'no-reply', 'noreply', 'office', 'postmaster', 'press', 'privacy', 'sales',
  'security', 'support', 'team', 'webmaster',
]);

// Popular providers used for typo suggestions.
const POPULAR_DOMAINS = [
  'gmail.com', 'googlemail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'live.com',
  'icloud.com', 'aol.com', 'msn.com', 'protonmail.com', 'proton.me', 'yahoo.co.uk',
  'hotmail.co.uk', 'btinternet.com', 'mail.com', 'gmx.com', 'zoho.com', 'yandex.com',
];

const LOCAL_RE = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const DOMAIN_LABEL_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

function normalizeEmail(raw) {
  return String(raw || '').trim().replace(/^mailto:/i, '').toLowerCase();
}

function checkSyntax(email) {
  if (!email) return 'Empty address';
  if (email.length > 254) return 'Address is longer than 254 characters';
  const at = email.lastIndexOf('@');
  if (at <= 0 || at === email.length - 1) return 'Missing @ or missing name/domain';
  if (email.indexOf('@') !== at) return 'More than one @';
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (local.length > 64) return 'Name part is longer than 64 characters';
  if (!LOCAL_RE.test(local)) return 'Name part has invalid characters or dots';
  const labels = domain.split('.');
  if (labels.length < 2) return 'Domain has no extension (e.g. .com)';
  if (!labels.every((l) => DOMAIN_LABEL_RE.test(l))) return 'Domain has invalid characters';
  if (!/^[a-z]{2,}$/i.test(labels[labels.length - 1]) && !/^xn--/i.test(labels[labels.length - 1])) {
    return 'Domain extension is not valid';
  }
  return null;
}

/** Changes between two words; two letters swapped count as one. */
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** Real providers whose names look like a typo of a bigger one. */
const LOOKALIKES = new Set(['ymail.com', 'email.com', 'gmx.net', 'rocketmail.com', 'fastmail.com', 'hushmail.com', 'yahoo.co', 'live.co']);
const DOT_COM_TYPOS = new Set(['con', 'cm', 'co', 'om', 'comm', 'coom', 'cim', 'vom', 'xom', 'clm', 'cpm']);

/**
 * The provider someone probably meant. Names of four letters or fewer (aol,
 * msn, live) only count when just the ending is wrong: too many real companies
 * are one letter away. Another country's ending (yahoo.ca) is not a typo.
 */
function suggestDomain(domain) {
  if (POPULAR_DOMAINS.includes(domain) || LOOKALIKES.has(domain)) return null;
  const split = (d) => [d.slice(0, d.indexOf('.')), d.slice(d.indexOf('.') + 1)];
  const [name, ending] = split(domain);
  let best = null;
  let bestDist = 3;
  for (const candidate of POPULAR_DOMAINS) {
    const [right, rightEnding] = split(candidate);
    const wrongEnding = ending !== rightEnding;
    if (wrongEnding && !(rightEnding === 'com' && DOT_COM_TYPOS.has(ending))) continue;
    const most = right.length <= 4 ? 0 : right.length <= 6 ? 1 : 2;
    const off = editDistance(name, right);
    if (off <= most && off + (wrongEnding ? 1 : 0) < bestDist) {
      best = candidate;
      bestDist = off + (wrongEnding ? 1 : 0);
    }
  }
  return best;
}

/** Gmail's own rules: 6 to 30 letters and numbers, dots and a +tag don't count. */
function checkGmailName(local) {
  const name = local.split('+')[0].replace(/\./g, '');
  if (/[^a-z0-9]/.test(name)) return { status: 'invalid', reason: 'Gmail addresses only have letters, numbers and dots' };
  if (name.length < 6 || name.length > 30) return { status: 'risky', reason: 'Gmail addresses have 6 to 30 letters and numbers' };
  return null;
}

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error('DNS timeout'), { code: 'ETIMEOUT' })), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** The domain has no such record, as opposed to a lookup that went wrong. */
const NO_RECORD = ['ENODATA', 'ENOTFOUND', 'NXDOMAIN'];
const COULD_NOT_TELL = { ok: null, detail: 'Could not reach DNS to check the domain' };

/** One lookup, tried twice when it goes wrong. Resolves to [] when there is no such record. */
async function lookUp(find, timeoutMs) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await withTimeout(find(), timeoutMs);
    } catch (err) {
      if (err.code === 'ENODATA') return [];
      if (NO_RECORD.includes(err.code) || attempt === 2) throw err;
    }
  }
}

/**
 * Look up whether a domain can receive mail.
 * Returns { ok: true|false|null, detail } — null means "could not tell". Only
 * a clear answer makes an address invalid: those are left out of campaigns.
 */
async function checkDomainMail(domain, resolver = dns, timeoutMs = 5000) {
  try {
    const mx = await lookUp(() => resolver.resolveMx(domain), timeoutMs);
    // A "null MX" (RFC 7505) record means the domain explicitly accepts no mail.
    if (mx.length === 1 && (mx[0].exchange === '' || mx[0].exchange === '.')) {
      return { ok: false, detail: 'Domain says it does not accept email' };
    }
    if (mx.length > 0) return { ok: true, detail: `${mx.length} mail server(s)` };
    // No MX: mail may still go to the domain's own address, but a website there rarely takes it.
    const a = await lookUp(() => resolver.resolve4(domain), timeoutMs);
    if (a.length > 0) return { ok: null, detail: 'Domain has a website but no mail server' };
  } catch (err) {
    if (!NO_RECORD.includes(err.code)) return COULD_NOT_TELL;
    return { ok: false, detail: 'Domain does not exist' };
  }
  return { ok: false, detail: 'Domain has no mail server' };
}

/**
 * Verify a list of addresses. Each unique domain is looked up once.
 * options.checkDns (default true), options.resolver (for tests), options.concurrency.
 */
async function verifyEmails(rawEmails, options = {}) {
  const { checkDns = true, resolver = dns, concurrency = 10, timeoutMs = 5000 } = options;
  const results = rawEmails.map((raw) => {
    const email = normalizeEmail(raw);
    const result = { input: raw, email, status: 'valid', reasons: [], suggestion: null };
    const syntaxError = checkSyntax(email);
    if (syntaxError) {
      result.status = 'invalid';
      result.reasons.push(syntaxError);
      return result;
    }
    const [local, domain] = email.split('@');
    result.domain = domain;
    if (DISPOSABLE_DOMAINS.has(domain)) {
      result.status = 'invalid';
      result.reasons.push('Disposable / throwaway email domain');
      return result;
    }
    const gmail = /^(gmail|googlemail)\.com$/.test(domain) ? checkGmailName(local) : null;
    if (gmail) {
      result.status = gmail.status;
      result.reasons.push(gmail.reason);
      if (gmail.status === 'invalid') return result;
    }
    if (ROLE_LOCAL_PARTS.has(local) || ROLE_LOCAL_PARTS.has(local.split('+')[0])) {
      result.status = 'risky';
      result.reasons.push('Role address (shared inbox, lower reply rate)');
    }
    const suggestion = suggestDomain(domain);
    if (suggestion) {
      result.status = 'risky';
      result.suggestion = `${local}@${suggestion}`;
      result.reasons.push(`Possible typo — did you mean ${suggestion}?`);
    }
    return result;
  });

  if (checkDns) {
    const domains = [...new Set(results.filter((r) => r.domain && r.status !== 'invalid').map((r) => r.domain))];
    const domainInfo = new Map();
    let next = 0;
    const worker = async () => {
      while (next < domains.length) {
        const d = domains[next++];
        domainInfo.set(d, await checkDomainMail(d, resolver, timeoutMs));
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, domains.length) }, worker));

    for (const r of results) {
      const info = r.domain && domainInfo.get(r.domain);
      if (!info) continue;
      if (info.ok === false) {
        r.status = 'invalid';
        r.reasons.push(info.detail);
      } else if (info.ok === null) {
        if (r.status === 'valid') r.status = 'risky';
        r.reasons.push(info.detail);
      }
    }
  }

  const summary = { total: results.length, valid: 0, risky: 0, invalid: 0, duplicates: 0 };
  const seen = new Set();
  for (const r of results) {
    summary[r.status]++;
    if (seen.has(r.email)) {
      r.duplicate = true;
      summary.duplicates++;
    }
    seen.add(r.email);
  }
  return { results, summary };
}

module.exports = {
  verifyEmails,
  checkSyntax,
  suggestDomain,
  normalizeEmail,
  DISPOSABLE_DOMAINS,
  ROLE_LOCAL_PARTS,
};
