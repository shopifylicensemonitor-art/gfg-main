/**
 * lib/visitorIp.js — the visitor's address, for request limits and the list of
 * signed-in devices.
 *
 * On Netlify a request reaches the app without a connection of its own, so
 * Express knows no address and every visitor would share one limit. Netlify
 * sets this header itself; anywhere else a visitor could make it up.
 */
function visitorIp(req) {
  const onNetlify = !!(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME);
  const fromNetlify = onNetlify && String((req.headers && req.headers['x-nf-client-connection-ip']) || '').trim();
  return fromNetlify || req.ip || (req.socket && req.socket.remoteAddress) || '';
}

module.exports = { visitorIp };
