/**
 * lib/addressRules.js — the mistakes people, forms and scraped lists make in
 * email addresses: what can be put right, what surely bounces, and which two
 * spellings are the same mailbox.
 */

const SAME_PROVIDER = {
  'googlemail.com': 'gmail.com', 'me.com': 'icloud.com', 'mac.com': 'icloud.com',
  'protonmail.com': 'proton.me', 'pm.me': 'proton.me', 'protonmail.ch': 'proton.me',
};

/** One key for every spelling of a mailbox: a +tag never counts, and at Gmail dots don't either. */
function sameMailboxKey(address) {
  const [name = '', given = ''] = String(address || '').trim().toLowerCase().split('@');
  const domain = SAME_PROVIDER[given] || given;
  const base = name.split('+')[0] || name;
  return `${domain === 'gmail.com' ? base.replace(/\./g, '') : base}@${domain}`;
}

/** What a copied web page or a form leaves around an address. Only things that are never part of one. */
function cleanAddress(raw) {
  let text = String(raw ?? '').normalize('NFKC').replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, '').trim();
  const inBrackets = /<([^<>\s]+@[^<>\s]+)>/.exec(text); // Ada Lovelace <ada@shop.com>
  if (inBrackets) text = inBrackets[1];
  return text
    .replace(/^mailto:/i, '').replace(/\?(subject|body|cc|bcc)=.*$/i, '')
    .replace(/^(?:%20|%3c|u003[ce]|\\u003[ce]|&lt;|&gt;)+/i, '').replace(/(?:%20|%3e|\\?u003[ce]|&gt;|&lt;)+$/i, '')
    .replace(/\s*[([{]\s*at\s*[)\]}]\s*/gi, '@').replace(/\s*[([{]\s*dot\s*[)\]}]\s*/gi, '.')
    .replace(/^["'`´‘’“”<([{:;,.\s*•-]+/, '').replace(/["'`´‘’“”>)\]}:;,.\s!?*/\\]+$/, '')
    .replace(/\s*@\s*/, '@');
}

/** Endings of files, not of places: logo@2x.png is a picture. */
const FILE_ENDINGS = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'avif', 'bmp', 'ico', 'css', 'js', 'json', 'pdf', 'mp4', 'woff', 'woff2', 'php', 'html', 'htm']);
/** Made up for examples, or an error tool's own code in a web page. */
const NOBODY_THERE = /^(example\.(com|org|net)|your-?(domain|company|website|site|store|shop|business|email)\.(com|net|org)|domain\.com|.*\.?sentry\.io|sentry.*\.wixpress\.com|sentry-next\.wixpress\.com|test\.com)$/;
/** What a form shows before someone types. */
const STAND_INS = new Set(['your', 'yourname', 'your.name', 'your-name', 'your_name', 'youremail', 'your.email', 'your-email', 'your_email', 'myemail', 'emailaddress', 'email.address', 'youremailaddress', 'firstname', 'lastname', 'firstname.lastname', 'first.last', 'firstnamelastname', 'first_last', 'username', 'yourusername', 'noemail', 'no.email', 'no-email', 'no_email', 'null', 'undefined', 'n.a', 'notprovided', 'not.provided', 'notavailable', 'someone', 'somebody']);
/** Often typed to get past a form, but some of them are real. */
const DOUBTFUL = new Set(['test', 'tests', 'testing', 'test1', 'test123', 'tester', 'testuser', 'email', 'name', 'user', 'none', 'nobody', 'na', 'fake', 'example', 'sample', 'demo', 'spam', 'john.doe', 'johndoe', 'jane.doe', 'janedoe', 'asd', 'asdf', 'asdfg', 'asdfgh', 'asdfasdf', 'qwe', 'qwerty', 'qwertyuiop', 'zxcv', 'zxcvbn', 'abc', 'abcd', 'abc123', '123', '1234', '12345', '123456', '1234567', '12345678', '123456789', 'aaa', 'xxx']);
/** Letters and signs a provider has never given out in a name. */
const PROVIDER_NAMES = [
  { is: /^(yahoo\.[a-z.]+|ymail\.com|rocketmail\.com|aol\.com)$/, called: 'Yahoo and AOL', ok: /^[a-z0-9](?:[a-z0-9._+-]*[a-z0-9_])?$/ },
  { is: /^(outlook|hotmail|live|msn)\.[a-z.]+$/, called: 'Outlook and Hotmail', ok: /^[a-z0-9_](?:[a-z0-9._+-]*[a-z0-9_-])?$/ },
  { is: /^(icloud|me|mac)\.com$/, called: 'iCloud', ok: /^[a-z0-9](?:[a-z0-9._+-]*[a-z0-9_-])?$/ },
];
/** Providers whose name gets stuck to what came after it: gmail.comphone. */
const BIG = ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'aol.com', 'protonmail.com'];

/** The domain without what got stuck to it, or null when nothing did. */
function unstuckDomain(domain) {
  const twice = /^([a-z0-9-]+(?:\.[a-z0-9-]+)+)\1$/.exec(domain); // shop.comshop.com
  if (twice) return twice[1];
  const glued = BIG.find((big) => domain.startsWith(big) && /^[a-z0-9-]/.test(domain.slice(big.length)));
  if (glued) return glued;
  return /\.(com|net|org)\.\1$/.test(domain) ? domain.replace(/\.[a-z]+$/, '') : null; // shop.com.com
}

/**
 * What is wrong with a well-formed address: { status, reason, suggestion } or
 * null. 'invalid' only for what can't be a person's mailbox; those are left
 * out of campaigns.
 */
function checkRules(local, domain) {
  const base = local.split('+')[0];
  const instead = (name, at = domain) => `${name}@${at}`;
  if (FILE_ENDINGS.has(domain.split('.').pop())) return { status: 'invalid', reason: 'This is the name of a file, not an email address' };
  if (NOBODY_THERE.test(domain)) return { status: 'invalid', reason: 'This domain is only used in examples or by website tools' };
  if (STAND_INS.has(base)) return { status: 'invalid', reason: 'This is a form’s sample text, not a real name' };

  const right = unstuckDomain(domain);
  if (right) return { status: 'invalid', reason: 'Something is stuck to the end of the domain', suggestion: instead(local, right) };
  if (/^(?:u003[ce]|x3[ce]|%20|%3c)/.test(local)) {
    const name = local.replace(/^(?:u003[ce]|x3[ce]|%20|%3c)+/, '');
    if (name) return { status: 'invalid', reason: 'Web page code is stuck to the front', suggestion: instead(name) };
  }
  if (/^20(?:info|sales|support|hello|contact)$/.test(local)) return { status: 'risky', reason: 'The 20 in front is probably web page code', suggestion: instead(local.slice(2)) };
  if (/^www\.(?=.)/.test(local)) return { status: 'risky', reason: 'It starts with www., which belongs to websites', suggestion: instead(local.slice(4)) };
  const phone = /^\+?\d(?:[\d.-]*\d)?(?=[a-z])/.exec(local);
  if (phone && phone[0].replace(/\D/g, '').length >= 9) return { status: 'risky', reason: 'A phone number seems stuck to the front', suggestion: instead(local.slice(phone[0].length)) };

  // QQ and NetEase give out numbers as names.
  const numbers = /^\d+$/.test(base) && /^(qq|163|126|139|189)\.com$/.test(domain);
  if (numbers) return null;
  if (DOUBTFUL.has(base) || /^([a-z0-9])\1{3,}$/.test(base)) return { status: 'risky', reason: 'This looks typed just to fill in a form' };
  if (/^[a-f0-9]{24,}$/.test(base)) return { status: 'risky', reason: 'This looks made by a computer, not a person’s address' };
  const provider = PROVIDER_NAMES.find((p) => p.is.test(domain));
  if (provider && !provider.ok.test(local)) return { status: 'risky', reason: `${provider.called} addresses don’t look like this` };
  return null;
}

module.exports = { sameMailboxKey, cleanAddress, checkRules };
