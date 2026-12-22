/**
 * lib/adminAccess.js — who may sign in, and who is a platform admin.
 *
 * Peak Xender is a SaaS with solo accounts: anyone with a verified Google
 * address can sign in and gets their own private account.
 *
 * ADMIN_EMAIL (env, or the saved setting) lists the platform admins, comma-
 * separated. Admins get the admin area (all accounts, suspend/restore,
 * limits); they are ordinary customers for their own data.
 *
 * SIGNUP_MODE=closed stops new sign-ups: only people who already have an
 * account, and admins, can sign in. Default: open.
 */

function parseAllowed(value) {
  return new Set(
    String(value || '')
      .split(/[,;\s]+/)
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.includes('@'))
  );
}

function signupsOpen(env = process.env) {
  return String(env.SIGNUP_MODE || 'open').toLowerCase() !== 'closed';
}

/**
 * Can this Google sign-in go ahead?
 * 'ok' | 'unverified' | 'signup_closed' | 'suspended'
 */
function checkSignIn(email, verified, { adminValue = '', existingUser = null, env = process.env } = {}) {
  if (verified === false) return 'unverified';
  if (existingUser && existingUser.status === 'suspended') return 'suspended';
  if (existingUser) return 'ok';
  if (parseAllowed(adminValue).has(String(email || '').trim().toLowerCase())) return 'ok';
  return signupsOpen(env) ? 'ok' : 'signup_closed';
}

function isAdminEmail(email, adminValue) {
  return parseAllowed(adminValue).has(String(email || '').trim().toLowerCase());
}

module.exports = { parseAllowed, checkSignIn, isAdminEmail, signupsOpen };
