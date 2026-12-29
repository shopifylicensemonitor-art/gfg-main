import { describe, expect, it } from 'vitest';
import { asHtml, cleanHtml, excerpt, hasText, isSimple } from './emailHtml';

describe('the simple email editor', () => {
  it('keeps text, links, lists and pictures as they are', () => {
    const html = '<p>Hi {{first_name}}, <b>look</b>:</p><ul><li>One</li></ul><p><a href="https://shop.example/?a=1&amp;b=2" target="_blank">Shop</a><br><img src="https://shop.example/a.png" alt="A"></p>';
    expect(cleanHtml(html)).toBe(html);
    expect(isSimple(html)).toBe(true);
  });

  it('drops anything that can run, and links that aren’t links', () => {
    expect(cleanHtml('<p onclick="x()">Hi<script>x()</script><img src="x" onerror="x()"></p>')).toBe('<p>Hi<img></p>');
    expect(cleanHtml('<a href="javascript:x()">a</a><a href=" JAVASCRIPT:x()">b</a><a href="{{unsubscribe_link}}">c</a>')).toBe('<a>a</a><a>b</a><a href="{{unsubscribe_link}}">c</a>');
  });

  it('keeps the looks the formatting buttons give, and no others', () => {
    const html = '<p style="text-align: center;"><u>Hi</u> <s>old</s> <span style="color: rgb(180, 35, 24); font-family: Georgia, serif;">sale</span></p>';
    expect(cleanHtml(html)).toBe(html);
    expect(isSimple(html)).toBe(true);
    expect(cleanHtml('<p style="color: red; position: fixed; background-image: url(x)">Hi</p>')).toBe('<p style="color: red">Hi</p>');
    expect(cleanHtml('<span style="color: url(javascript:x)">Hi</span>')).toBe('Hi');
  });

  it('turns pasted tables and sections into lines', () => {
    expect(cleanHtml('<table><tr><td>A</td><td>B</td></tr><tr><td>C</td></tr></table>')).toBe('<div>A B </div><div>C </div>');
    expect(cleanHtml('<section><span style="color:red">Red</span></section>', { looks: false })).toBe('<div>Red</div>');
  });

  it('keeps what was bold in Google Docs, and only that', () => {
    expect(cleanHtml('<b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr"><span style="font-weight:400">Plain </span><span style="font-weight:700">bold</span></p></b>'))
      .toBe('<p>Plain <b>bold</b></p>');
  });

  it.each([
    ['a table layout', '<table><tr><td>Hi</td></tr></table>'],
    ['its own styles', '<p style="padding:20px">Hi</p>'],
    ['a style sheet', '<style>p{color:red}</style><p>Hi</p>'],
    ['a whole page', '<html><body><p>Hi</p></body></html>'],
    ['a comment', '<p>Hi</p><!-- keep me -->'],
  ])('leaves %s to the HTML tab', (_, html) => expect(isSimple(html)).toBe(false));

  it('gives typed text its lines and paragraphs', () => {
    expect(asHtml('Hi {{first_name}},\n\nJust checking in.\nSam')).toBe('<p>Hi {{first_name}},</p><p>Just checking in.<br>Sam</p>');
    expect(asHtml('<p>Already</p>')).toBe('<p>Already</p>');
    expect(asHtml('')).toBe('');
  });

  it('tells an empty email from one with a picture', () => {
    expect(hasText('<p><br></p> &nbsp;')).toBe(false);
    expect(hasText('<style>p{}</style>')).toBe(false);
    expect(hasText('<p><img src="https://a.example/b.png"></p>')).toBe(true);
  });

  it('reads the first words across lines', () => {
    expect(excerpt('<p>Hi Ada,</p><p>We <b>met</b> in May.<br>Sam</p>')).toBe('Hi Ada, We met in May. Sam');
    expect(excerpt('<p>one two three</p>', 7)).toBe('one two…');
  });
});
