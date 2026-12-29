/**
 * lib/outages.js — emails and lost connections: which ones surely never left,
 * so they can wait and try again, and which ones may have.
 */
const NO_CONNECTION = ['ENOTFOUND', 'EAI_AGAIN', 'EDNS', 'ECONNREFUSED', 'ENETUNREACH', 'ENETDOWN', 'EHOSTUNREACH'];
const NO_CONNECTION_TEXT = /\bgetaddrinfo\b|\bconnect E[A-Z]+\b|^Connection timeout$|^Greeting never received$/;

/** True if there was no connection at all, so the email can't have left. A connection lost halfway doesn't count. */
function neverLeft(err) {
  if (!err) return false;
  return NO_CONNECTION.includes(err.code) || err.syscall === 'connect' || NO_CONNECTION_TEXT.test(String(err.message || ''))
    || (err.cause !== err && neverLeft(err.cause));
}

/** Tries while there is no connection: 5, 10, ... then every 30 minutes, for about two days. */
const MOST_WAITS = 100;
const minutesToWait = (waits) => Math.min(30, 5 * (waits + 1));

/** Why an email the app lost sight of isn't sent again. */
const MAYBE_SENT = 'It may have gone out: Peak Xender stopped while sending it. It isn’t sent again, so nobody gets it twice.';

module.exports = { neverLeft, minutesToWait, MOST_WAITS, MAYBE_SENT };
