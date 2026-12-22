const test = require('node:test');
const assert = require('node:assert/strict');
const { checkSignIn, parseAllowed } = require('../lib/adminAccess');

test('no admin email set: nobody can sign in', () => {
  assert.equal(checkSignIn('me@gmail.com', true, ''), 'no_admin');
  assert.equal(checkSignIn('me@gmail.com', true, '   '), 'no_admin');
  assert.equal(checkSignIn('me@gmail.com', true, undefined), 'no_admin');
});

test('only listed, verified addresses get in', () => {
  const allowed = 'Me@Gmail.com, partner@example.com';
  assert.equal(checkSignIn('me@gmail.com', true, allowed), 'ok');
  assert.equal(checkSignIn('PARTNER@example.com', undefined, allowed), 'ok');
  assert.equal(checkSignIn('stranger@gmail.com', true, allowed), 'unauthorized');
  assert.equal(checkSignIn('me@gmail.com', false, allowed), 'unverified');
  assert.deepEqual([...parseAllowed('a@x.com;b@y.com  c@z.com, nope')], ['a@x.com', 'b@y.com', 'c@z.com']);
});
