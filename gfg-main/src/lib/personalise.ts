/**
 * personalise.ts — how an email reads for one person: its {{placeholders}}
 * filled in and one of each {this|that} picked. The same rules as the server's
 * lib/personalise.js; test/fixtures/personalise.json holds both to them.
 */
export type Fields = Record<string, unknown>;

const NAME = ['name', 'first_name', 'firstname'];
const STORE = ['store', 'store_name', 'storename'];

/** Someone's saved details: an object, or the same as JSON text. */
export function parseFields(fields: unknown): Fields {
  if (!fields) return {};
  if (typeof fields !== 'string') return fields as Fields;
  try {
    return JSON.parse(fields) || {};
  } catch {
    return {};
  }
}

const words = (value: unknown) => (value == null ? '' : String(value));

/** What the list itself says for this placeholder. */
function ownValue(key: string, fields: Fields): string {
  const normal = key.toLowerCase();
  if (NAME.includes(normal)) return words(fields.first_name || fields.name || fields.firstName);
  if (STORE.includes(normal)) return words(fields.store_name || fields.store || fields.storeName);
  const match = [normal, key].find((k) => fields[k] != null) ?? Object.keys(fields).find((k) => k.toLowerCase() === normal);
  return match === undefined ? '' : words(fields[match]);
}

function valueOf(placeholder: string, recipient: string, fields: Fields, sender: string): string {
  const [key, fallback = ''] = placeholder.split('|').map((part) => part.trim());
  const normal = key.toLowerCase();
  const [localPart = '', domain = ''] = recipient.split('@');
  if (normal === 'email') return recipient;
  if (normal === 'date') return new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  if (normal === 'sname') return domain.split('.')[0];
  if (normal === 'brand') return sender || words(fields.brand) || fallback;
  const own = ownValue(key, fields) || fallback;
  if (NAME.includes(normal)) return own || localPart;
  if (STORE.includes(normal)) return own || domain;
  return own;
}

const DOUBLE = /\{\{([^{}]+)\}\}/g;
const SINGLE = /\{([a-zA-Z0-9_\-\s]+)\}/g;
const CHOICE = /\{([^{}]*\|[^{}]*)\}/;

/** True if the text has {this|that} choices, so it reads differently from one person to the next. */
export const hasChoices = (text: string) => CHOICE.test(text.replace(DOUBLE, ''));

function pickChoices(text: string, pick: (options: number) => number): string {
  let result = text;
  for (let match = CHOICE.exec(result); match; match = CHOICE.exec(result)) {
    const options = match[1].split('|');
    result = result.slice(0, match.index) + options[pick(options.length)] + result.slice(match.index + match[0].length);
  }
  return result;
}

const anyOf = (options: number) => Math.floor(Math.random() * options);

/** The text as one person gets it. A placeholder without a value disappears. */
export function personalise(text: string, recipient: string, fields: unknown, sender = '', pick = anyOf): string {
  const details = parseFields(fields);
  // The values wait outside while the choices are picked: a store called "Shoes | Bags" isn't a choice.
  const values: string[] = [];
  const setAside = (_: string, placeholder: string) => `\u0000${values.push(valueOf(placeholder, recipient, details, sender)) - 1}\u0000`;
  return pickChoices(text.replace(DOUBLE, setAside).replace(SINGLE, setAside), pick)
    // eslint-disable-next-line no-control-regex
    .replace(/\u0000(\d+)\u0000/g, (_, i) => values[Number(i)]);
}

/** A placeholder to offer in the editor, e.g. "First name" for {{first_name}}. */
export interface Placeholder { label: string; token: string }

/** "first_name" and "firstName" as "First name". */
export function fieldLabel(key: string): string {
  const spaced = key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** What these people's lists can fill in. Name, store and address always work. */
export function placeholdersFor(people: { fields?: unknown }[]): Placeholder[] {
  const usual = [
    { label: 'First name', token: '{{first_name}}' },
    { label: 'Store', token: '{{store_name}}' },
    { label: 'Email', token: '{{email}}' },
  ];
  const covered = new Set([...NAME, ...STORE, 'email']);
  const own = new Map<string, Placeholder>();
  for (const key of people.flatMap((p) => Object.keys(parseFields(p.fields)))) {
    const normal = key.toLowerCase();
    if (!covered.has(normal) && /^[\w\- ]+$/.test(key)) own.set(normal, { label: fieldLabel(key), token: `{{${key}}}` });
  }
  return [...usual, ...own.values()];
}
