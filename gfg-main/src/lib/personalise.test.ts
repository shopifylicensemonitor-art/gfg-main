import { describe, expect, it } from 'vitest';
import examples from '../../../test/fixtures/personalise.json';
import { hasChoices, personalise, placeholdersFor } from './personalise';

describe('personalise', () => {
  // The same examples the server's own version is tested with.
  it.each(examples as { about: string; text: string; to: string; fields: object; sender?: string; out: string[] }[])('$about', ({ text, to, fields, sender, out }) => {
    const seen = new Set(Array.from({ length: 40 }, () => personalise(text, to, fields, sender)));
    for (const result of seen) expect(out).toContain(result);
    expect(seen.size).toBe(out.length);
  });

  it('lets the caller pick, so a preview can stand still', () => {
    expect(personalise('{Hi|Hello} {{first_name}}', 'ada@shop.example', '{"first_name":"Ada"}', '', () => 1)).toBe('Hello Ada');
  });

  it('knows a choice from a placeholder with its own words', () => {
    expect(hasChoices('Hi {{first_name|there}}')).toBe(false);
    expect(hasChoices('{Hi|Hello} {{first_name}}')).toBe(true);
  });

  it('offers what the list has, once', () => {
    const people = [{ fields: { first_name: 'Ada', city: 'Lagos' } }, { fields: '{"City":"Abuja","lastOrder":"May"}' }, {}];
    expect(placeholdersFor(people)).toEqual([
      { label: 'First name', token: '{{first_name}}' },
      { label: 'Store', token: '{{store_name}}' },
      { label: 'Email', token: '{{email}}' },
      { label: 'City', token: '{{City}}' },
      { label: 'Last order', token: '{{lastOrder}}' },
    ]);
  });
});
