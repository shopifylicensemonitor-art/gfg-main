import { expect, it } from 'vitest';
import { fontsIn, isFontName, stack } from '@/lib/webFonts';

it('finds the web fonts an email uses, and passes over the ones every device has', () => {
  const own = { name: 'Space Grotesk', kind: 'sans-serif' as const };
  expect(fontsIn(`<p style="font-family: ${stack(own)}">Hi</p><p style="font-family: Georgia, serif">there</p>`)).toEqual(['Space Grotesk']);
  expect(['Lora', 'Source Sans 3', "x');}", ''].map(isFontName)).toEqual([true, true, false, false]);
});
