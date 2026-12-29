const test = require('node:test');
const assert = require('node:assert/strict');
const { simplePage, gmailResultPage } = require('../lib/simplePage');

const NASTY = '</script><img src=x onerror=alert(1)>"&';

test('the pages the server shows never run what someone else wrote', () => {
  assert.ok(!simplePage({ title: NASTY, text: NASTY }).includes('<img'));
  for (const page of [gmailResultPage({ result: 'connected', email: NASTY }), gmailResultPage({ result: 'failed', error: NASTY })]) {
    assert.ok(!page.includes('<img'), 'neither in the text nor in the script');
    assert.equal(page.match(/<\/script>/g).length, 2, 'only the page’s own scripts');
  }
});

test('the Gmail window tells the app how it went', () => {
  const connected = gmailResultPage({ result: 'connected', email: 'ada@shop.example' });
  assert.match(connected, /"type":"GOOGLE_AUTH_SUCCESS","email":"ada@shop\.example"/);
  assert.match(connected, /accounts\?gmail=connected/);
  assert.match(connected, /^leave\(\);/m, 'and doesn’t keep people waiting');
  assert.match(gmailResultPage({ result: 'failed', error: 'No' }), /"type":"GOOGLE_AUTH_ERROR","error":"No"/);
  assert.doesNotMatch(gmailResultPage({ result: 'failed', error: 'No' }), /^leave\(\);/m, 'a problem stays until it is read');
});
