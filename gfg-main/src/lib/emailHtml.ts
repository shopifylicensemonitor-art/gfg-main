/**
 * emailHtml.ts — what the simple email editor can hold. An email with its own
 * design (tables, styles, a whole page) stays in the HTML tab, so opening it
 * never changes it.
 */
const KEPT = new Set(['P', 'DIV', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SPAN', 'A', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'BLOCKQUOTE', 'IMG', 'HR']);
const DROPPED = 'script, style, head, title, meta, link, iframe, object, embed, template, noscript, svg, button, input, select, textarea';
const ATTRIBUTES: Record<string, string[]> = { A: ['href', 'target', 'rel', 'title'], IMG: ['src', 'alt', 'title', 'width', 'height'] };
/** The looks the formatting buttons give. Anything else (spacing, layout) belongs to a designed email. */
const LOOKS = new Set(['color', 'background-color', 'font-family', 'font-size', 'text-align']);
const safeLook = (line: string) => {
  const [name, ...rest] = line.split(':');
  return LOOKS.has(name.trim().toLowerCase()) && rest.length === 1 && !/url\(|expression|[<>\\]/i.test(rest[0]);
};
function looksOf(style: string): string {
  const lines = style.split(';').filter((line) => line.trim());
  return lines.every(safeLook) ? style : lines.filter(safeLook).map((line) => line.trim()).join('; ');
}
/** Blocks we don't keep become a line of their own instead of running into the next one. */
const LINES = 'tr, section, article, header, footer, main, aside, h4, h5, h6, pre, dt, dd, figure, address, center';

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html').body;

/** Links may go to the web, an address, a phone, or whatever a placeholder fills in. */
const safeLink = (url: string) => /^\s*(https?:|mailto:|tel:|#|\{\{|$)/i.test(url) || !/^[^/?#]*:/.test(url.trim());
const safeImage = (url: string) => /^\s*(https?:|data:image\/|cid:|\{\{)/i.test(url);

function tidy(parent: Element, doc: Document, looks: boolean) {
  for (const node of [...parent.childNodes]) {
    if (node.nodeType === Node.TEXT_NODE) continue;
    if (!(node.nodeType === Node.ELEMENT_NODE) || (node as Element).matches(DROPPED)) {
      node.parentNode?.removeChild(node);
      continue;
    }
    const el = node as Element;
    tidy(el, doc, looks);
    // Google Docs wraps what you copy in a <b> that isn't bold, and marks what is with a style.
    const style = el.getAttribute('style') || '';
    const notBold = el.matches('b, strong') && /font-weight:\s*(normal|400)/i.test(style);
    const kept = looks ? looksOf(style) : '';
    if (!KEPT.has(el.tagName) || notBold || (el.tagName === 'SPAN' && (!kept || /font-(weight|style)/i.test(style)))) {
      const inside = [...el.childNodes];
      const as = el.matches(LINES) ? 'div' : /font-weight:\s*(bold|[6-9]00)/i.test(style) ? 'b' : /font-style:\s*italic/i.test(style) ? 'i' : null;
      if (as) {
        const now = doc.createElement(as);
        if (kept) now.setAttribute('style', kept);
        now.append(...inside);
        el.replaceWith(now);
      } else {
        el.replaceWith(...inside, ...(el.matches('td, th') ? [' '] : []));
      }
      continue;
    }
    for (const { name, value } of [...el.attributes]) {
      if (name === 'style' && kept) {
        if (kept !== value) el.setAttribute('style', kept);
        continue;
      }
      const ok = (ATTRIBUTES[el.tagName] || []).includes(name) && (name !== 'href' || safeLink(value)) && (name !== 'src' || safeImage(value));
      if (!ok) el.removeAttribute(name);
    }
  }
}

/** Only what the simple editor offers. looks: also colours, fonts, sizes and alignment; what you paste comes without. */
export function cleanHtml(html: string, { looks = true } = {}): string {
  const body = parse(html);
  tidy(body, body.ownerDocument, looks);
  return body.innerHTML;
}

/** True if the simple editor can hold this email without losing anything. */
export function isSimple(html: string): boolean {
  if (/<(!doctype|html|head|body|style|link|meta|title|script)\b/i.test(html)) return false;
  return cleanHtml(html) === parse(html).innerHTML;
}

/** Text typed without any HTML, with its lines and paragraphs kept. */
export function asHtml(text: string): string {
  if (/<[a-z!/][^>]*>/i.test(text)) return text;
  return text.trim().split(/\n\s*\n/).filter(Boolean).map((p) => `<p>${p.trim().replace(/\r?\n/g, '<br>')}</p>`).join('');
}

/** True if words have a colour of their own, picked for white paper. */
export const hasColour = (html: string) => /style="[^"]*color:/i.test(html);

/** True if there is something to read or see. */
export const hasText = (html: string) => /<img\b/i.test(html)
  || html.replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '').replace(/<[^>]*>|&nbsp;/g, '').trim() !== '';

/** The first words of an email, for a list. */
export function excerpt(html: string, most = 120): string {
  const text = (parse(html.replace(/<(br|\/p|\/div|\/li)\b/gi, ' $&')).textContent || '').replace(/\s+/g, ' ').trim();
  return text.length > most ? `${text.slice(0, most).trimEnd()}…` : text;
}

/** Where a block starts or ends: two in a row are one new line. */
const EDGE = '\u0001';
const BLOCKS = 'p, div, h1, h2, h3, h4, h5, h6, ul, ol, li, blockquote, table, tr, section, article, header, footer, pre';

/** The email as plain text, for a mail app: paragraphs stay apart and a link shows its address. */
export function asPlain(html: string): string {
  const body = parse(html);
  body.querySelectorAll(DROPPED).forEach((el) => el.remove());
  const read = (node: Node): string => {
    // Line breaks in the code itself aren't line breaks in the email.
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent || '').replace(/[ \t\r\n]+/g, ' ');
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as Element;
    if (el.tagName === 'BR') return '\n';
    const inside = [...el.childNodes].map(read).join('');
    if (el.tagName === 'A') {
      const url = (el.getAttribute('href') || '').trim();
      // Only Peak Xender can make a link that takes one person off the list.
      if (/\{\{\s*unsubscribe_link/i.test(url)) return '';
      const address = url.replace(/^(mailto|tel):/i, '');
      return !url || url.startsWith('#') || inside.trim().replace(/\/$/, '') === address.replace(/\/$/, '') ? inside : inside.trim() ? `${inside.trim()} (${address})` : address;
    }
    if (el.tagName === 'LI') return `${EDGE}- ${inside.trim()}${EDGE}`;
    if (el.tagName === 'P' || /^H\d$/.test(el.tagName) || el.matches('ul, ol, blockquote')) return `\n\n${inside.trim()}\n\n`;
    return el.matches(BLOCKS) ? `${EDGE}${inside}${EDGE}` : inside;
  };
  return [...body.childNodes].map(read).join('')
    // eslint-disable-next-line no-control-regex
    .replace(/( *\u0001 *)+/g, '\n').replace(/\u00a0/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
