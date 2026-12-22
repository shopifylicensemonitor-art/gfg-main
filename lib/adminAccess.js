/**
 * lib/adminAccess.js — who may sign in with Google.
 *
 * ADMIN_EMAIL (env, or the saved setting) holds one or more addresses,
 * separated by commas. When it is empty nobody can sign in: an empty
 * setting used to let any Google account in, including on the live site.
 */

const NO_ADMIN_MESSAGE =
  'Sign-in is locked: no admin email is set. Set ADMIN_EMAIL on the server (one or more addresses, comma-separated).';

function parseAllowed(value) {
  return new Set(
    String(value || '')
      .split(/[,;\s]+/)
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.includes('@'))
  );
}

/** 'ok' | 'no_admin' | 'unverified' | 'unauthorized' */
function checkSignIn(email, verified, allowedValue) {
  const allowed = parseAllowed(allowedValue);
  if (allowed.size === 0) return 'no_admin';
  if (verified === false) return 'unverified';
  return allowed.has(String(email || '').trim().toLowerCase()) ? 'ok' : 'unauthorized';
}

module.exports = { parseAllowed, checkSignIn, NO_ADMIN_MESSAGE };
