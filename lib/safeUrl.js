/**
 * lib/safeUrl.js — keep customer-supplied addresses off the server's own network.
 *
 * Customers can point the AI settings at their own provider. The server then
 * calls that address, so without a check a customer could make it reach
 * private addresses (cloud metadata, databases, localhost services).
 * Platform admins may still use a local server such as Ollama.
 */

const dns = require('dns').promises;
const net = require('net');

function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168)
      || (a === 100 && b >= 64 && b <= 127)
      || a >= 224;
  }
  const v6 = ip.toLowerCase();
  if (v6 === '::1' || v6 === '::') return true;
  if (v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe80')) return true;
  const mapped = v6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  return mapped ? isPrivateAddress(mapped[1]) : false;
}

/**
 * Throws a clear Error unless url is an https address on the public internet.
 * allowPrivate: admins may use http and local addresses.
 */
async function assertPublicUrl(url, { allowPrivate = false, lookup = dns.lookup } = {}) {
  let parsed;
  try {
    parsed = new URL(String(url));
  } catch (_) {
    throw new Error('That server address is not a valid URL.');
  }
  if (!['https:', 'http:'].includes(parsed.protocol)) throw new Error('The server address must start with https://.');
  if (allowPrivate) return parsed;
  if (parsed.protocol !== 'https:') throw new Error('The server address must start with https://.');
  if (parsed.username || parsed.password) throw new Error('Put the API key in the key field, not in the address.');

  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (/^(localhost|.*\.localhost|.*\.local|.*\.internal)$/i.test(host)) {
    throw new Error('Local and private server addresses are not allowed.');
  }
  const addresses = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addresses.length) throw new Error(`Could not find the server ${host}.`);
  if (addresses.some((a) => isPrivateAddress(a.address))) {
    throw new Error('Local and private server addresses are not allowed.');
  }
  return parsed;
}

module.exports = { assertPublicUrl, isPrivateAddress };
