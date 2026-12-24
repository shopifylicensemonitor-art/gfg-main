/**
 * lib/publicAddress.js — the web address other people reach this server at.
 *
 * Emails are read on other computers, where a link to localhost leads nowhere.
 * Without a public address, emails keep their own links, opens and clicks
 * aren't counted, and unsubscribing goes by email.
 */
const ONLY_NEARBY = /^(localhost|.+\.(localhost|local)|\[::1?\]|(0|10|127)(\.\d+){3}|(192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))(\.\d+){2})$/i;

/** TRACKING_BASE_URL without the slash at the end, or null if only this computer or its network can open it. */
function publicAddress(value = process.env.TRACKING_BASE_URL) {
  let url;
  try { url = new URL(value); } catch (_) { return null; }
  if (!/^https?:$/.test(url.protocol) || ONLY_NEARBY.test(url.hostname)) return null;
  return String(value).trim().replace(/\/+$/, '');
}

module.exports = { publicAddress };
