/** Web fonts are asked for in the email itself, and only when there are any. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { fontsIn, withFonts } = require('../lib/emailFonts');

test('an email asks for its web fonts, and stays as it is without any', () => {
  const lora = '<p><span style="font-family: &quot;Playfair Display&quot;, Georgia, serif">Hi</span></p>';
  assert.deepEqual(fontsIn(lora), ['Playfair Display']);
  assert.match(withFonts(lora), /@import url\('https:\/\/fonts\.googleapis\.com\/css2\?family=Playfair\+Display:/);
  assert.ok(withFonts(lora).endsWith(lora));
  for (const same of ['', '<p>Hi</p>', '<p style="font-family: Georgia, serif">Hi</p>', `<style>p{}</style>${lora}`]) assert.equal(withFonts(same), same);
  assert.deepEqual(fontsIn('<p style="font-family: x\');}evil, serif">'), [], 'nothing but a plain name gets through');
});
