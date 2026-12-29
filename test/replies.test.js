process.env.USE_SQLITE = 'true';
const test = require('node:test');
const assert = require('node:assert/strict');
const { splitReply, readReply, isAutoReply, kindOfReply } = require('../lib/replies');

const OURS = 'Want a quick call about pricing? Unsubscribe here if you are not interested.';

test('their own words are told apart from the emails repeated under them', () => {
  for (const quoted of [
    `On Mon, 21 Dec 2026 at 10:02, Ada Obi <ada@brightlane.example> wrote:\n> ${OURS}`,
    `On Mon, 21 Dec 2026 at 10:02, Ada Obi from Brightlane\n<ada@brightlane.example> wrote:\n\n> ${OURS}`,
    `-----Original Message-----\nFrom: Ada\n${OURS}`,
    `________________________________\nFrom: Ada\nSent: Monday\n${OURS}`,
    `From: Ada Obi <ada@brightlane.example>\nSent: Monday\nTo: Maya\n${OURS}`,
    `Am Mo., 21. Dez. 2026 um 10:02 Uhr schrieb Ada Obi <ada@brightlane.example>:\n> ${OURS}`,
  ]) {
    assert.deepEqual(splitReply(`Thanks, noted.\r\n\r\nMaya\r\n\r\n${quoted}`), { text: 'Thanks, noted.\n\nMaya', quoted }, quoted.slice(0, 30));
  }
  assert.deepEqual(splitReply('On Monday I wrote to you.\nMaya'), { text: 'On Monday I wrote to you.\nMaya', quoted: '' });
  const between = 'Hi\n\nOn Mon, 21 Dec 2026, Ada <a@b.example> wrote:\n> When?\nFriday\n> Where?\nHere';
  assert.deepEqual(splitReply(between), { text: between, quoted: '' }, 'answers between the lines stay in sight');
  assert.equal(readReply({ body_text: '', body_html: '<style>p{}</style><p>Hi <b>Ada</b></p><p>Yes &amp; no</p>' }).text, 'Hi Ada\n\nYes & no');
});

test('the label comes from their own words', () => {
  const kind = (text, more) => kindOfReply(splitReply(`${text}\n\nOn Mon, 21 Dec 2026, Ada <a@b.example> wrote:\n> ${OURS}`).text, more);
  assert.equal(kind('Thanks, noted.'), 'neutral');
  assert.equal(kind('Yes, tell me more!'), 'hot_lead');
  assert.equal(kind('We’re not interested, basically.'), 'unsubscribe');
  assert.equal(kind('Please don’t email me again'), 'unsubscribe');
  assert.equal(kind('Who are you?'), 'question');
  assert.equal(kind('It is basically fine.'), 'neutral', '“basically” has no call in it');
  assert.equal(kind('Back on Monday. For pricing write to Tom.', { automatic: true }), 'out_of_office');
  assert.ok(isAutoReply('Automatic reply: Hello') && isAutoReply('Out of Office') && isAutoReply('Hi', (n) => (n === 'Auto-Submitted' ? 'auto-replied' : '')));
  assert.ok(!isAutoReply('Re: Hello', (n) => (n === 'Auto-Submitted' ? 'no' : '')));
});
