/**
 * webFonts.ts — fonts for emails beyond the ones every device has. They come
 * from Google Fonts; lib/emailFonts.js on the server asks for them in the
 * emails that go out.
 */
export type FontKind = 'sans-serif' | 'serif' | 'monospace';
export interface OwnFont { name: string; kind: FontKind }

/** What most readers see instead. */
export const STAND_IN: Record<FontKind, string> = { 'sans-serif': 'Arial', serif: 'Georgia', monospace: 'Courier New' };
export const stack = ({ name, kind }: OwnFont) => `'${name}', ${kind === 'monospace' ? "'Courier New'" : STAND_IN[kind]}, ${kind}`;

export const WEB_FONTS: OwnFont[] = [
  { name: 'DM Sans', kind: 'sans-serif' }, { name: 'Lato', kind: 'sans-serif' }, { name: 'Montserrat', kind: 'sans-serif' }, { name: 'Nunito', kind: 'sans-serif' },
  { name: 'Poppins', kind: 'sans-serif' }, { name: 'Work Sans', kind: 'sans-serif' }, { name: 'Libre Baskerville', kind: 'serif' }, { name: 'Lora', kind: 'serif' },
  { name: 'Merriweather', kind: 'serif' }, { name: 'Playfair Display', kind: 'serif' },
];

const HAVE = new Set(['arial', 'arial black', 'georgia', 'tahoma', 'times', 'times new roman', 'trebuchet ms', 'verdana', 'courier', 'courier new', 'helvetica', 'helvetica neue',
  'segoe ui', 'calibri', 'cambria', 'garamond', 'geneva', 'impact', 'lucida grande', 'lucida sans unicode', 'palatino', 'palatino linotype', 'comic sans ms',
  'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'inherit', 'initial', 'unset', 'var']);

/** Letters, numbers and spaces, as font names are. */
export const isFontName = (name: string) => /^[A-Za-z][A-Za-z0-9 ]{1,39}$/.test(name.trim());

/** The fonts an email asks for that a device may not have. */
export function fontsIn(html: string): string[] {
  const text = html.replace(/&quot;|&#34;/gi, "'");
  const names = [...text.matchAll(/font-family\s*:\s*['"]?([A-Za-z][A-Za-z0-9 ]{1,39}?)['"]?\s*(?=[,;"'>])/gi)].map((m) => m[1].trim());
  return [...new Set(names)].filter((name) => !HAVE.has(name.toLowerCase())).slice(0, 5);
}

export const fontAddress = (name: string) => `https://fonts.googleapis.com/css2?family=${name.trim().replace(/ +/g, '+')}:wght@400;700&display=swap`;

/** Load them in this page too, so what you write looks like what goes out. */
export function loadFonts(names: string[]) {
  for (const name of names) {
    const href = fontAddress(name);
    if ([...document.head.querySelectorAll<HTMLLinkElement>('link[data-email-font]')].some((l) => l.dataset.emailFont === name)) continue;
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href });
    link.dataset.emailFont = name;
    document.head.append(link);
  }
}

/** True if Google Fonts has it, false if not, null when we couldn't ask. */
export async function onGoogleFonts(name: string): Promise<boolean | null> {
  try {
    const { ok, status } = await fetch(fontAddress(name));
    return ok ? true : status === 400 || status === 404 ? false : null;
  } catch {
    return null;
  }
}
