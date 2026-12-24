/**
 * emailHtml.ts — what the simple email editor can hold. An email with its own
 * design (tables, styles, a whole page) stays in the HTML tab, so opening it
 * never changes it.
 */
const KEPT = new Set(['P', 'DIV', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'A', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'BLOCKQUOTE', 'IMG', 'HR']);
const DROPPED = 'script, style, head, title, meta, link, iframe, object, embed, template, noscript, svg, button, input, select, textarea';
const ATTRIBUTES: Record<string, string[]> = { A: ['href', 'target', 'rel', 'title'], IMG: ['src', 'alt', 'title', 'width', 'height'] };
/** Blocks we don't keep become a line of their own instead of running into the next one. */
const LINES = 'tr, section, article, header, footer, main, aside, h4, h5, h6, pre, dt, dd, figure, address, center';

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html').body;

/** Links may go to the web, an address, a phone, or whatever a placeholder fills in. */
const safeLink = (url: string) => /^\s*(https?:|mailto:|tel:|#|\{\{|$)/i.test(url) || !/^[^/?#]*:/.test(url.trim());
const safeImage = (url: string) => /^\s*(https?:|data:image\/|cid:|\{\{)/i.test(url);

function tidy(parent: Element, doc: Document) {
  for (const node of [...parent.childNodes]) {
    if (node.nodeType === Node.TEXT_NODE) continue;
    if (!(node.nodeType === Node.ELEMENT_NODE) || (node as Element).matches(DROPPED)) {
      node.parentNode?.removeChild(node);
      continue;
    }
    const el = node as Element;
    tidy(el, doc);
    // Google Docs wraps what you copy in a <b> that isn't bold, and marks what is with a style.
    const style = el.getAttribute('style') || '';
    const notBold = el.matches('b, strong') && /font-weight:\s*(normal|400)/i.test(style);
    if (!KEPT.has(el.tagName) || notBold) {
      const inside = [...el.childNodes];
      const as = el.matches(LINES) ? 'div' : /font-weight:\s*(bold|[6-9]00)/i.test(style) ? 'b' : /font-style:\s*italic/i.test(style) ? 'i' : null;
      if (as) {
        const kept = doc.createElement(as);
        kept.append(...inside);
        el.replaceWith(kept);
      } else {
        el.replaceWith(...inside, ...(el.matches('td, th') ? [' '] : []));
      }
      continue;
    }
    for (const { name, value } of [...el.attributes]) {
      const ok = (ATTRIBUTES[el.tagName] || []).includes(name) && (name !== 'href' || safeLink(value)) && (name !== 'src' || safeImage(value));
      if (!ok) el.removeAttribute(name);
    }
  }
}

/** Only what the simple editor offers: text, bold, links, lists, headings and pictures. */
export function cleanHtml(html: string): string {
  const body = parse(html);
  tidy(body, body.ownerDocument);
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

/** True if there is something to read or see. */
export const hasText = (html: string) => /<img\b/i.test(html)
  || html.replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '').replace(/<[^>]*>|&nbsp;/g, '').trim() !== '';

/** The first words of an email, for a list. */
export function excerpt(html: string, most = 120): string {
  const text = (parse(html.replace(/<(br|\/p|\/div|\/li)\b/gi, ' $&')).textContent || '').replace(/\s+/g, ' ').trim();
  return text.length > most ? `${text.slice(0, most).trimEnd()}…` : text;
}
