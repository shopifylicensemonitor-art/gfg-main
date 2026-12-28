/**
 * lib/emailFonts.js — lets mail apps that can (Apple Mail, Thunderbird) fetch a
 * font from Google Fonts. The others ignore this and show the next font in the
 * list, which every computer and phone has. The app's own preview does the same
 * (gfg-main/src/lib/webFonts.ts).
 */
const HAVE = new Set(['arial', 'arial black', 'georgia', 'tahoma', 'times', 'times new roman', 'trebuchet ms', 'verdana', 'courier', 'courier new', 'helvetica', 'helvetica neue',
  'segoe ui', 'calibri', 'cambria', 'garamond', 'geneva', 'impact', 'lucida grande', 'lucida sans unicode', 'palatino', 'palatino linotype', 'comic sans ms',
  'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'inherit', 'initial', 'unset', 'var']);

function fontsIn(html) {
  const text = String(html || '').replace(/&quot;|&#34;/gi, "'");
  const names = [...text.matchAll(/font-family\s*:\s*['"]?([A-Za-z][A-Za-z0-9 ]{1,39}?)['"]?\s*(?=[,;"'>])/gi)].map((m) => m[1].trim());
  return [...new Set(names)].filter((name) => !HAVE.has(name.toLowerCase())).slice(0, 5);
}

/** The email with its fonts asked for. A design that brings its own styles is left as it is. */
function withFonts(html) {
  if (!html || /<(style|link|html|head)\b/i.test(html)) return html;
  const fonts = fontsIn(html);
  if (fonts.length === 0) return html;
  const lines = fonts.map((name) => `@import url('https://fonts.googleapis.com/css2?family=${name.replace(/ +/g, '+')}:wght@400;700&display=swap');`).join('');
  // Outlook on Windows would show Times instead of the next font, so it doesn't get to see this.
  return `<!--[if !mso]><!--><style>${lines}</style><!--<![endif]-->${html}`;
}

module.exports = { fontsIn, withFonts };
