import { describe, expect, it } from 'vitest';
import { fillPlaceholders } from './placeholders';

const maya = { name: 'Maya', store: 'Harbor Café' };
const read = (text: string) => fillPlaceholders(text, maya).map((p) => p.text).join('');

describe('fillPlaceholders', () => {
  it('fills single and double braces in any letter case', () => {
    expect(read('Hi {name}, about {{ Store }} and {STORE}')).toBe('Hi Maya, about Harbor Café and Harbor Café');
  });

  it('leaves out a placeholder the contact has nothing for, as a campaign does', () => {
    expect(read('Hi {name}{city}!')).toBe('Hi Maya!');
  });

  it('marks only the filled parts, and keeps text without placeholders as it is', () => {
    expect(fillPlaceholders('Hi {name}!', maya)).toEqual([
      { text: 'Hi ', filled: false },
      { text: 'Maya', filled: true },
      { text: '!', filled: false },
    ]);
    expect(read('No {placeholders here')).toBe('No {placeholders here');
    expect(fillPlaceholders('', maya)).toEqual([]);
  });
});
