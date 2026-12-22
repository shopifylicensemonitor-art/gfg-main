const test = require('node:test');
const assert = require('node:assert/strict');
const { checkSignIn, parseAllowed, isAdminEmail, signupsOpen } = require('../lib/adminAccess');

test('anyone with a verified Google address can sign up (solo accounts)', () => {
  assert.equal(checkSignIn('new@gmail.com', true, { env: {} }), 'ok');
  assert.equal(checkSignIn('new@gmail.com', undefined, { env: {} }), 'ok');
  assert.equal(checkSignIn('new@gmail.com', false, { env: {} }), 'unverified');
});

test('SIGNUP_MODE=closed lets existing accounts and admins in, but no one new', () => {
  const env = { SIGNUP_MODE: 'closed' };
  assert.equal(signupsOpen(env), false);
  assert.equal(signupsOpen({}), true);
  assert.equal(checkSignIn('new@gmail.com', true, { env }), 'signup_closed');
  assert.equal(checkSignIn('old@gmail.com', true, { env, existingUser: { id: 4, status: 'active' } }), 'ok');
  assert.equal(checkSignIn('Boss@Gmail.com', true, { env, adminValue: 'boss@gmail.com' }), 'ok');
});

test('a suspended account cannot sign in', () => {
  assert.equal(checkSignIn('bad@gmail.com', true, { env: {}, existingUser: { id: 9, status: 'suspended' } }), 'suspended');
});

test('platform admins come from the ADMIN_EMAIL list', () => {
  const list = 'Me@Gmail.com, partner@example.com';
  assert.equal(isAdminEmail('me@gmail.com', list), true);
  assert.equal(isAdminEmail('PARTNER@example.com', list), true);
  assert.equal(isAdminEmail('stranger@gmail.com', list), false);
  assert.equal(isAdminEmail('me@gmail.com', ''), false);
  assert.deepEqual([...parseAllowed('a@x.com;b@y.com  c@z.com, nope')], ['a@x.com', 'b@y.com', 'c@z.com']);
});
