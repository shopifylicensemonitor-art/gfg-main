const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET ||= 'test-secret';
process.env.GOOGLE_CLIENT_ID ||= 'test-id';
process.env.GOOGLE_CLIENT_SECRET ||= 'test-secret';
process.env.AWS_LAMBDA_FUNCTION_NAME = 'api'; // as on Netlify

const { visitorIp } = require('../lib/visitorIp');
const { handler } = require('../netlify/functions/api');

async function visit(ip) {
  const res = await handler({
    httpMethod: 'GET', path: '/api/auth/google-start', headers: { host: 'app.example', 'x-nf-client-connection-ip': ip },
    multiValueHeaders: {}, queryStringParameters: {}, body: null, isBase64Encoded: false,
  }, {});
  return Number(res.headers['ratelimit-remaining']);
}

test('on Netlify each visitor has their own request limit', async () => {
  const first = await visit('203.0.113.1');
  assert.ok(first > 0);
  assert.equal(await visit('203.0.113.1'), first - 1);
  assert.equal(await visit('203.0.113.2'), first, 'somebody else starts fresh');
});

test('elsewhere the Netlify header is not believed', () => {
  const { AWS_LAMBDA_FUNCTION_NAME, NETLIFY } = process.env;
  delete process.env.AWS_LAMBDA_FUNCTION_NAME;
  delete process.env.NETLIFY;
  try {
    assert.equal(visitorIp({ ip: '198.51.100.7', headers: { 'x-nf-client-connection-ip': '203.0.113.9' } }), '198.51.100.7');
  } finally {
    process.env.AWS_LAMBDA_FUNCTION_NAME = AWS_LAMBDA_FUNCTION_NAME;
    if (NETLIFY !== undefined) process.env.NETLIFY = NETLIFY;
  }
});
