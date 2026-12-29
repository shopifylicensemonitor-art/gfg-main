import { beforeEach, expect, it } from 'vitest';
import { applyLook, COLOURS, contrast, isStill, keptLook, OCEAN, setStill, shades } from './look';
import back from '../assets/ridge-back.svg?raw';
import middle from '../assets/ridge-middle.svg?raw';
import front from '../assets/ridge-front.svg?raw';

const WHITE: [number, number, number] = [1, 1, 1];
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
beforeEach(() => { localStorage.clear(); document.documentElement.removeAttribute('style'); });

it.each([...COLOURS.map((c) => c.hex), '#ffff00', '#ffffff', '#000000', '#00ff00', '#0000ff', '#ff0000'])('%s stays readable in every theme', (colour) => {
  const day = shades(colour, false).rgb;
  for (const paper of [WHITE, hex('#f2f2f7'), hex('#f3ead6'), hex('#fbf5e7')]) expect(contrast(day, paper)).toBeGreaterThanOrEqual(4.5);
  const night = shades(colour, true).rgb;
  for (const panel of [hex('#000000'), hex('#1c1c1e'), hex('#2c2c2e'), hex('#2b241c')]) expect(contrast(night, panel)).toBeGreaterThanOrEqual(4.5);
});

it('colours the page, remembers it, and goes back to Ocean', () => {
  const root = document.documentElement;
  applyLook({ accent: '#b83260', eyeCare: true, dark: false });
  expect(root.style.getPropertyValue('--primary')).toMatch(/^339/);
  expect(root).toHaveClass('eye-care');
  expect(keptLook()).toEqual({ accent: '#b83260', eyeCare: true });
  applyLook({ accent: '#0b3550', eyeCare: false, dark: true });
  expect(root.style.getPropertyValue('--primary')).toBe('');
  expect(root).not.toHaveClass('eye-care');
});

/** Quiet words and links also stand on the mountains behind the page (index.css). */
const hsl = (h: number, s: number, l: number) => { const a = (s / 100) * Math.min(l / 100, 1 - l / 100); return [0, 8, 4].map((n) => { const k = (n + h / 30) % 12; return l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }) as [number, number, number]; };
/** The most the three ridges cover together, wherever each has drifted to. */
const DARKEST = 0.86;
it('drifting ridges never cover more than that', () => {
  const cover = [back, middle, front].map((svg) => {
    const [top, bottom, from, to] = [/y1="(\d+)"/, /y2="(\d+)"/, /<stop stop-opacity="([\d.]+)"/, /offset="1" stop-opacity="([\d.]+)"/].map((r) => Number(r.exec(svg)![1]));
    return (y: number) => (y < top ? 0 : from + ((to - from) * (y - top)) / (bottom - top));
  });
  const most = Math.max(...Array.from({ length: 481 }, (_, y) => 1 - cover.reduce((left, c) => left * (1 - c(y)), 1)));
  expect(most).toBeGreaterThan(0.8);
  expect(most).toBeLessThanOrEqual(DARKEST);
});
it('the background can be stopped, and stays so when the colour changes', () => {
  setStill(true);
  applyLook({ accent: '#b83260', eyeCare: false, dark: false });
  expect(JSON.parse(localStorage.getItem('peak:look')!).still).toBe(true);
  setStill(false);
  expect(isStill()).toBe(false);
  expect(keptLook().accent).toBe('#b83260');
});
it.each([
  ['light', false, 0.15, hsl(240, 23.8, 95.9), hsl(240, 2.6, 38.2)],
  ['dark', true, 0.27, hsl(0, 0, 0), hsl(240, 2.5, 69)],
  ['light eye care', false, 0.15, hsl(41.4, 54.7, 89.6), hsl(33, 20, 31)],
  ['dark eye care', true, 0.27, hsl(33, 24, 7), hsl(35, 20, 68)],
] as const)('words read well over the mountains: %s', (_name, dark, ridge, page, quiet) => {
  const worst = COLOURS.map(({ name, hex: h }) => {
    const colour = h === OCEAN ? (dark ? hsl(190.4, 49, 60.8) : hsl(203.5, 75.8, 17.8)) : shades(h, dark).rgb;
    const behind = page.map((v, i) => v + (colour[i] - v) * ridge * DARKEST) as [number, number, number];
    return { name, quiet: contrast(quiet, behind), link: contrast(colour, behind) };
  });
  expect(worst.filter((w) => w.quiet < 4.5 || w.link < 4.5)).toEqual([]);
});
