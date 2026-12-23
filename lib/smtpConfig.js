/**
 * lib/smtpConfig.js — pick SMTP connection settings that match the port,
 * and turn common SMTP errors into plain advice.
 */

/** Port 465 is implicit TLS; 587 and 25 start plain and upgrade with STARTTLS. */
function resolveSmtpSecurity(port, secureFlag) {
  const p = Number(port) || 587;
  if (p === 465) return { port: p, secure: true };
  if (p === 587 || p === 25) return { port: p, secure: false };
  return { port: p, secure: Boolean(secureFlag) && secureFlag !== 'false' && secureFlag !== '0' };
}

function explainSmtpError(err) {
  const msg = String((err && err.message) || err || '');
  if (/wrong version number|tls_validate_record_header/i.test(msg)) {
    return 'SSL/TLS setting does not match the port. Use port 587 with SSL off, or port 465 with SSL on.';
  }
  if (/535|Invalid login|Username and Password not accepted|BadCredentials/i.test(msg)) {
    return 'The server rejected the username or password. For Gmail, use a 16-character app password (needs 2-Step Verification), not your normal password.';
  }
  if (/invalid_grant|unauthorized_client/i.test(msg)) return 'Google no longer lets Peak Xender send from this mailbox. Reconnect it under Sender Accounts.';
  if (/ENOTFOUND|EAI_AGAIN/i.test(msg)) return 'SMTP host not found. Check the host name (for Gmail: smtp.gmail.com).';
  if (/ETIMEDOUT|ECONNREFUSED|ECONNRESET/i.test(msg)) {
    return 'Could not reach the SMTP server on that port. Check the host and port, or whether a firewall blocks it.';
  }
  return msg;
}

module.exports = { resolveSmtpSecurity, explainSmtpError };
