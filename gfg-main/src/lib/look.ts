/**
 * look.ts — the colour you pick, turned into shades that stay readable: dark
 * enough for white words on the light theme, light enough for the dark one.
 * Applied to the page, and kept on this device so it starts without a flash.
 */

/** Read by the script in index.html before the page paints. */
const LOOK_KEY = 'peak:look';

export const OCEAN = '#0b3550';
/** Ready-made colours. The first is Peak Xender's own. */
export const COLOURS: { name: string; hex: string }[] = [
  { name: 'Ocean', hex: OCEAN }, { name: 'Lagoon', hex: '#0f7c80' }, { name: 'Forest', hex: '#2f7d4f' }, { name: 'Olive', hex: '#6f7a1f' },
  { name: 'Amber', hex: '#b7791f' }, { name: 'Clay', hex: '#b4532a' }, { name: 'Rose', hex: '#b83260' }, { name: 'Plum', hex: '#7d3f8c' }, { name: 'Graphite', hex: '#5f646b' },
];

export const isHex = (text: unknown): text is string => typeof text === 'string' && /^#[0-9a-f]{6}$/i.test(text);

type RGB = [number, number, number];
const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as RGB;

function hslOf(hex: string): RGB {
  const [r, g, b] = rgbOf(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s * 100, l * 100];
}

function rgbFromHsl([h, s, l]: RGB): RGB {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const part = (n: number) => { const k = (n + h / 30) % 12; return l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [part(0), part(8), part(4)];
}

const light = (rgb: RGB) => { const [r, g, b] = rgb.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** How well two colours read on each other: 4.5 is enough for normal words. */
export function contrast(a: RGB, b: RGB) {
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** The hardest backgrounds a coloured word stands on: eye care paper, and the lightest dark panel. */
const PAPER = rgbOf('#eadfc6');
const PANEL = rgbOf('#3a3a3c');

/** The shade of this colour for one theme, and the words on it. Written like the theme's own variables. */
export function shades(hex: string, dark: boolean) {
  const [h, s0, l0] = hslOf(hex);
  const s = dark ? Math.min(s0, 52) : s0;
  let l = dark ? Math.max(l0, 60) : Math.min(l0, 45);
  while (dark ? l < 95 && contrast(rgbFromHsl([h, s, l]), PANEL) < 4.6 : l > 5 && contrast(rgbFromHsl([h, s, l]), PAPER) < 5) l += dark ? 1 : -1;
  const write = (hsl: RGB) => `${hsl[0].toFixed(1)} ${hsl[1].toFixed(1)}% ${hsl[2].toFixed(1)}%`;
  return { colour: write([h, s, l]), words: dark ? write([h, Math.min(s, 60), 8]) : '0 0% 100%', rgb: rgbFromHsl([h, s, l]) };
}

const COLOURED = ['--primary', '--link', '--ring', '--chart-sent', '--sidebar-primary', '--sidebar-ring'];
const WORDS = ['--primary-foreground', '--sidebar-primary-foreground'];

/** Colours the page. Ocean is what the style sheet already has. */
export function applyLook({ accent, eyeCare, dark }: { accent: string; eyeCare: boolean; dark: boolean }) {
  const root = document.documentElement;
  const vars: Record<string, Record<string, string>> = {};
  if (isHex(accent) && accent.toLowerCase() !== OCEAN) {
    for (const theme of ['light', 'dark']) {
      const { colour, words } = shades(accent, theme === 'dark');
      vars[theme] = Object.fromEntries([...COLOURED.map((name) => [name, colour]), ...WORDS.map((name) => [name, words])]);
    }
  }
  for (const name of [...COLOURED, ...WORDS]) {
    const value = vars[dark ? 'dark' : 'light']?.[name];
    if (value) root.style.setProperty(name, value);
    else root.style.removeProperty(name);
  }
  root.classList.toggle('eye-care', eyeCare);
  try { localStorage.setItem(LOOK_KEY, JSON.stringify({ accent, eyeCare, vars, still: isStill() })); } catch { /* it only starts with a flash */ }
}

/** Whether the background stands still. For this device only: an old phone may want it, a computer not. */
export const isStill = () => document.documentElement.classList.contains('still');
export function setStill(still: boolean) {
  document.documentElement.classList.toggle('still', still);
  try { localStorage.setItem(LOOK_KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(LOOK_KEY) || '{}'), still })); } catch { /* until the next visit */ }
}

/** What this device used last, for before you sign in. */
export function keptLook(): { accent: string; eyeCare: boolean } {
  try {
    const { accent, eyeCare } = JSON.parse(localStorage.getItem(LOOK_KEY) || '{}');
    return { accent: isHex(accent) ? accent : OCEAN, eyeCare: eyeCare === true };
  } catch {
    return { accent: OCEAN, eyeCare: false };
  }
}
