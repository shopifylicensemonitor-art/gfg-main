/**
 * lib/googleOAuth.js — shared helpers for the two Google OAuth flows
 * (admin sign-in and connecting a Gmail sender account).
 */

const { google } = require('googleapis');

function isGoogleConfigured(env = process.env) {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

const NOT_CONFIGURED_MESSAGE =
  'Google sign-in is not configured on this server. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.';

/**
 * Redirect URI for a callback path. An explicit env value wins; otherwise
 * it is built from the request's own host, so the same address is used for
 * the consent URL and for the code exchange (Google requires an exact match).
 */
function redirectUriFor(req, callbackPath, envValue) {
  if (envValue) return envValue;
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000';
  const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  const protocol = forwarded || (isLocal ? 'http' : 'https');
  return `${protocol}://${host}${callbackPath}`;
}

function createOAuth2Client(redirectUri) {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    redirectUri
  );
}

module.exports = { isGoogleConfigured, NOT_CONFIGURED_MESSAGE, redirectUriFor, createOAuth2Client };
