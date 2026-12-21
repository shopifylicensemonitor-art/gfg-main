const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', require('../routes/auth'));
  const { requireAuth } = require('../middleware/session');
  app.use('/api/campaigns', requireAuth, (_req, res) => res.json({ ok: true }));
  app.use('/api/accounts', requireAuth, (_req, res) => res.json({ ok: true }));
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

test('PIN login endpoint no longer exists', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/auth/pin-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '1234' }),
    });
    assert.equal(res.status, 404);
  });
});

test('a PIN header does not grant access to protected routes', async () => {
  process.env.ACCESS_PIN = '1234';
  try {
    await withServer(async (base) => {
      const res = await fetch(`${base}/api/campaigns`, { headers: { 'X-Access-Pin': '1234' } });
      assert.equal(res.status, 401);
    });
  } finally {
    delete process.env.ACCESS_PIN;
  }
});

test('only the Gmail connect callback paths skip auth', async () => {
  await withServer(async (base) => {
    assert.equal((await fetch(`${base}/api/accounts/callback`)).status, 200);
    assert.equal((await fetch(`${base}/api/campaigns/callback`)).status, 401);
    assert.equal((await fetch(`${base}/api/campaigns/auth-url`)).status, 401);
  });
});

// Close the database the routes opened so the test process can exit cleanly.
test.after(async () => {
  const { getDb } = require('../db');
  const db = await getDb();
  if (db && typeof db.close === 'function') await db.close();
});
