const test = require('node:test');
const assert = require('node:assert/strict');
const { unsubscribeToken, verifyUnsubscribeToken, unsubscribeHeaders } = require('../lib/unsubscribe');

test('unsubscribe tokens verify only for their own queue item', () => {
  const t = unsubscribeToken(42);
  assert.equal(verifyUnsubscribeToken(42, t), true);
  assert.equal(verifyUnsubscribeToken(43, t), false);
  assert.equal(verifyUnsubscribeToken(42, 'nope'), false);
  assert.equal(verifyUnsubscribeToken(42, undefined), false);
});

test('List-Unsubscribe goes to the sender, never another mailbox', () => {
  const h = unsubscribeHeaders('me@gmail.com', 7, 'https://app.example.com/');
  assert.match(h['List-Unsubscribe'], /<mailto:me@gmail\.com\?subject=unsubscribe>/);
  assert.match(h['List-Unsubscribe'], /<https:\/\/app\.example\.com\/api\/track\/unsubscribe\/7\?t=[0-9a-f]{32}>/);
  assert.equal(h['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.doesNotMatch(h['List-Unsubscribe'], /unsubscribe\+/);
});

test('One-Click is only advertised for https links', () => {
  const local = unsubscribeHeaders('me@gmail.com', 7, 'http://localhost:3123');
  assert.equal(local['List-Unsubscribe-Post'], undefined);
  assert.deepEqual(unsubscribeHeaders('me@gmail.com', null, 'https://x.test'), {
    'List-Unsubscribe': '<mailto:me@gmail.com?subject=unsubscribe>',
  });
});
