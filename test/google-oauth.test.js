const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { redirectUriFor, isGoogleConfigured } = require('../lib/googleOAuth');
// Load the routes (and with them any local .env) up front, so tests that
// clear the Google keys are not undone by dotenv on first require.
require('../routes/auth');

function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', require('../routes/auth'));
  return app;
}

async function withServer(fn) {
  const server = createApp().listen(0);
  try {
    await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('redirect URI follows the request host unless the env sets one', () => {
  const local = { headers: { host: 'localhost:3123' } };
  assert.equal(redirectUriFor(local, '/api/auth/callback'), 'http://localhost:3123/api/auth/callback');

  const proxied = { headers: { host: 'internal:8080', 'x-forwarded-host': 'app.example.com', 'x-forwarded-proto': 'https' } };
  assert.equal(redirectUriFor(proxied, '/api/accounts/callback'), 'https://app.example.com/api/accounts/callback');

  assert.equal(
    redirectUriFor(local, '/api/auth/callback', 'https://fixed.example.com/cb'),
    'https://fixed.example.com/cb'
  );
});

test('isGoogleConfigured needs both client id and secret', () => {
  assert.equal(isGoogleConfigured({}), false);
  assert.equal(isGoogleConfigured({ GOOGLE_CLIENT_ID: 'id' }), false);
  assert.equal(isGoogleConfigured({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 's' }), true);
});

test('google-url explains when Google sign-in is not configured', async () => {
  const saved = { id: process.env.GOOGLE_CLIENT_ID, secret: process.env.GOOGLE_CLIENT_SECRET };
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;
  try {
    await withServer(async (base) => {
      const res = await fetch(`${base}/api/auth/google-url`);
      assert.equal(res.status, 503);
      assert.match((await res.json()).error, /not configured/);
    });
  } finally {
    if (saved.id !== undefined) process.env.GOOGLE_CLIENT_ID = saved.id;
    if (saved.secret !== undefined) process.env.GOOGLE_CLIENT_SECRET = saved.secret;
  }
});

test('login callback without a code returns to the login page with an error', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/auth/callback`, { redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.match(res.headers.get('location'), /\/login\?auth_error=failed$/);
  });
});

test('settings reject a Bearer header that is not a valid token', async () => {
  await withServer(async (base) => {
    for (const method of ['GET', 'POST']) {
      const res = await fetch(`${base}/api/auth/settings`, {
        method,
        headers: { Authorization: 'Bearer fake', 'Content-Type': 'application/json' },
        body: method === 'POST' ? JSON.stringify({ ADMIN_EMAIL: 'attacker@example.com' }) : undefined,
      });
      assert.equal(res.status, 401, `${method} /settings`);
    }
  });
});

test.after(async () => {
  const { getDb } = require('../db');
  const db = await getDb();
  if (db && typeof db.close === 'function') await db.close();
});
