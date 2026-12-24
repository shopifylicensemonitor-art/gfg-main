/**
 * lib/personalise.js — fills an email's {{placeholders}} and picks its
 * {spintax|options} for one person. The composer's live preview follows the
 * same rules (gfg-main/src/lib/personalise.ts); test/fixtures/personalise.json
 * holds both to them.
 */
const { parseSpintax } = require('../execution/spintax');

const NAME = ['name', 'first_name', 'firstname'];
const STORE = ['store', 'store_name', 'storename'];

/** Someone's saved details: stored as JSON text, or already an object. */
function parseFields(fields) {
  if (!fields) return {};
  if (typeof fields !== 'string') return fields;
  try {
    return JSON.parse(fields) || {};
  } catch (_) {
    return {};
  }
}

/** What the list itself says for this placeholder, without falling back on the address. */
function ownValue(key, fields) {
  const normal = key.toLowerCase();
  if (NAME.includes(normal)) return fields.first_name || fields.name || fields.firstName || '';
  if (STORE.includes(normal)) return fields.store_name || fields.store || fields.storeName || '';
  const match = [normal, key].find((k) => fields[k] != null) ?? Object.keys(fields).find((k) => k.toLowerCase() === normal);
  return match === undefined || fields[match] == null ? '' : String(fields[match]);
}

/** What goes in place of a placeholder: "first_name", or "first_name|there" with words for people without one. */
function valueOf(placeholder, recipient, fields, senderName) {
  const [key, fallback = ''] = placeholder.split('|').map((part) => part.trim());
  const normal = key.toLowerCase();
  const [localPart = '', domain = ''] = String(recipient || '').split('@');
  if (normal === 'email') return recipient || '';
  if (normal === 'date') return new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  if (normal === 'sname') return domain.split('.')[0];
  if (normal === 'brand') return senderName || fields.brand || fallback;
  const own = ownValue(key, fields) || fallback;
  if (NAME.includes(normal)) return own || localPart;
  if (STORE.includes(normal)) return own || domain;
  return own;
}

const DOUBLE = /\{\{([^{}]+)\}\}/g;
const SINGLE = /\{([a-zA-Z0-9_\-\s]+)\}/g;

/** The text as one person gets it. A placeholder without a value disappears. */
function personalise(text, recipient, fields, senderName) {
  if (!text) return text;
  const details = parseFields(fields);
  // The values wait outside while the options are picked: a store called "Shoes | Bags" isn't a choice.
  const values = [];
  const setAside = (_, placeholder) => `\u0000${values.push(String(valueOf(placeholder, recipient, details, senderName))) - 1}\u0000`;
  return parseSpintax(text.replace(DOUBLE, setAside).replace(SINGLE, setAside)).replace(/\u0000(\d+)\u0000/g, (_, i) => values[i]);
}

const FILLED_ANYWAY = new Set(['email', 'date', 'sname', 'brand', 'unsubscribe_link']);

/** The placeholders in these texts that need something from the contact list. */
function placeholdersIn(...texts) {
  const found = new Map();
  for (const text of texts) {
    for (const pattern of [DOUBLE, SINGLE]) {
      for (const [, raw] of String(text || '').matchAll(pattern)) {
        const key = raw.trim();
        if (!key.includes('|') && !FILLED_ANYWAY.has(key.toLowerCase())) found.set(key.toLowerCase(), key);
      }
    }
  }
  return [...found.values()];
}

/**
 * For each placeholder, how many of these people have nothing saved for it, and
 * what one of them sees instead. Leaves out the ones everybody has.
 */
function missingValues(people, ...texts) {
  const details = people.map((p) => parseFields(p.fields));
  return placeholdersIn(...texts).flatMap((field) => {
    const without = people.filter((_, i) => !ownValue(field, details[i]));
    return without.length === 0 ? [] : [{ field, people: without.length, shows: valueOf(field, without[0].recipient_email, {}, '') }];
  });
}

module.exports = { personalise, parseFields, placeholdersIn, missingValues };
