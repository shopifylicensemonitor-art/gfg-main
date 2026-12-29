/**
 * quickPeople.ts — the people of a Quick Send, read from what was pasted, a
 * file, or a saved list.
 */
import { extractEmailsAndUrlsFromCell, normalizeHeaderKey, parseCSV, suggestFieldMapping, type ParsedCSV } from '@/lib/csvParser';
import { parseFields } from '@/lib/personalise';
import { PUBLIC_PROVIDERS } from '@/lib/publicProviders';

export interface Person {
  email: string;
  fields: Record<string, string>;
  /** False when this can't be an email address. */
  ok: boolean;
}

/** Which detail each column of a spreadsheet holds: "email", "first_name", …, or "skip". */
export type Columns = Record<string, string>;

export interface PeopleFound {
  people: Person[];
  duplicates: number;
  /** Set when it was a table, so its columns can be changed. */
  table?: ParsedCSV;
  columns?: Columns;
  /** The columns to ask about. */
  unknown?: string[];
}

/** The same shape the server asks for. */
const SHAPE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/;
const ADDRESS = /[^\s@<>(),;:"']+@[^\s@<>(),;:"']+\.[a-z0-9-]{2,}/gi;
const HAS_ADDRESS = new RegExp(ADDRESS.source, 'i');
export const isAddress = (email: string) => SHAPE.test(email);
export const domainOf = (email: string) => email.split('@')[1]?.toLowerCase() ?? '';
/** Gmail, Yahoo and the like, not a business's own address. */
export const isFreeMail = (email: string) => PUBLIC_PROVIDERS.has(domainOf(email));

/** Everyone once: the first one stays. */
export function once(people: Person[]): { people: Person[]; duplicates: number } {
  const seen = new Set<string>();
  const kept = people.filter(({ email }) => {
    const key = email.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { people: kept, duplicates: people.length - kept.length };
}

/** The column with the most addresses in its first rows; its name decides between equals. */
function emailColumn({ headers, rows }: ParsedCSV): string | undefined {
  const score = (header: string) => rows.slice(0, 20).filter((row) => HAS_ADDRESS.test(row[header] || '')).length + (suggestFieldMapping(header) === 'email' ? 0.5 : 0);
  return headers.map((header) => ({ header, n: score(header) })).filter(({ n }) => n > 0).sort((a, b) => b.n - a.n)[0]?.header;
}

/** Titles that surely mean one of the usual details, the best one first. */
const SURE: Record<string, string[]> = {
  first_name: ['first_name', 'firstname', 'fname', 'first', 'name', 'contact_name', 'lead_name'],
  store_name: ['store_name', 'storename', 'store', 'shop_name', 'shopname', 'shop', 'company_name', 'company', 'brand_name', 'brand', 'website', 'domain'],
  niche: ['niche', 'industry', 'category', 'vertical'],
  pain_point: ['pain_point', 'painpoint', 'pain', 'problem', 'issue'],
};
/** The details an email can use, whatever the list is about. */
export const USUAL = ['email', ...Object.keys(SURE)];
/** Placeholders that are filled another way, so a column can't be called that. */
const BUILT_IN = ['date', 'sname', 'brand', 'unsubscribe_link'];

/** A column's own name as a placeholder, one that no other column has. */
export function ownField(table: ParsedCSV, header: string, others: Iterable<string>): string {
  const taken = new Set([...others, ...BUILT_IN, 'email', 'skip']);
  const own = normalizeHeaderKey(header) || `column_${table.headers.indexOf(header) + 1}`;
  let name = own;
  for (let n = 2; taken.has(name); n += 1) name = `${own}_${n}`;
  return name;
}

/**
 * A first guess at what the columns hold. What you chose before for a column of
 * that name wins. One it doesn't know keeps its own name: none is left out.
 */
export function guessColumns(table: ParsedCSV, before: Columns = {}): Columns {
  const email = emailColumn(table);
  const known = new Map<string, string>();
  const claim = (header: string | undefined, field: string) => {
    if (header !== undefined && !known.has(header) && ![...known.values()].includes(field)) known.set(header, field);
  };
  claim(email, 'email');
  for (const header of table.headers) if (before[header] && before[header] !== 'skip') claim(header, before[header]);
  for (const [field, titles] of Object.entries(SURE)) {
    for (const title of titles) claim(table.headers.find((h) => !known.has(h) && normalizeHeaderKey(h) === title), field);
  }
  for (const header of table.headers) if (!known.has(header)) known.set(header, ownField(table, header, known.values()));
  return Object.fromEntries(table.headers.map((header) => [header, known.get(header)!]));
}

/** Columns with something in them that we don't recognise, and that you haven't told us about before. */
export const unknownColumns = (table: ParsedCSV, columns: Columns, before: Columns = {}) => table.headers.filter((header) =>
  !USUAL.includes(columns[header]) && (!before[header] || before[header] === 'skip') && table.rows.some((row) => row[header]));

/** The people in a table. A cell with several addresses is several people. */
export function peopleIn(table: ParsedCSV, columns: Columns): { people: Person[]; duplicates: number } {
  const email = table.headers.find((header) => columns[header] === 'email');
  if (!email) return { people: [], duplicates: 0 };
  return once(table.rows.flatMap((row) => {
    const cell = (row[email] || '').trim();
    if (!cell) return [];
    const { emails, url } = extractEmailsAndUrlsFromCell(cell);
    const fields: Record<string, string> = {};
    for (const header of table.headers) {
      const field = columns[header];
      if (field && field !== 'email' && field !== 'skip' && row[header]) fields[field] = row[header];
    }
    if (url) {
      fields.store_url ||= url;
      fields.store_name ||= url;
    }
    return emails.map((address) => ({ email: address, fields, ok: isAddress(address) }));
  }));
}

const tidyName = (text: string) => text.replace(/mailto:/gi, '').replace(/^[\s"'<>(),;:|-]+|[\s"'<>(),;:|-]+$/g, '');

/** Addresses written one per line or in a row, with or without names: "Ada <ada@shop.com>", "Ada: ada@shop.com". */
function peopleInText(text: string): Person[] {
  return text.split(/\r?\n/).filter((line) => line.trim() && !line.startsWith('#')).flatMap((line): Person[] => {
    const found = [...line.matchAll(ADDRESS)];
    if (found.length === 0) {
      const attempt = line.split(/[\s,;<>]+/).find((word) => word.includes('@'));
      return attempt ? [{ email: attempt, fields: {}, ok: false }] : [];
    }
    let end = 0;
    return found.map((match) => {
      const before = tidyName(line.slice(end, match.index));
      end = match.index! + match[0].length;
      const after = found.length === 1 ? tidyName(line.slice(end)) : '';
      const name = before || after;
      const email = match[0].toLowerCase().replace(/^mailto:/, '');
      return { email, fields: name ? { first_name: name } : {}, ok: isAddress(email) };
    });
  });
}

/** A table has several columns, and they aren't all addresses. */
function tableIn(text: string): ParsedCSV | null {
  const [first = '', second = ''] = text.split(/\r?\n/).filter((line) => line.trim());
  const cells = first.split(/[,;\t]/).map((cell) => cell.trim()).filter(Boolean);
  if (cells.length < 2 || !HAS_ADDRESS.test(`${first} ${second}`)) return null;
  if (cells.every((cell) => cell.includes('@'))) return null;
  if (/<[^>]*@[^>]*>/.test(first)) return null;
  const table = parseCSV(text);
  return table.headers.length > 1 && table.rows.length > 0 ? table : null;
}

/** Everyone in a pasted text or a file. */
export function readPeople(text: string, before: Columns = {}): PeopleFound {
  const table = tableIn(text);
  if (!table) return once(peopleInText(text));
  const columns = guessColumns(table, before);
  return { ...peopleIn(table, columns), table, columns, unknown: unknownColumns(table, columns, before) };
}

/** People of a saved list. */
export function fromContacts(contacts: { email: string; fields?: unknown }[]): { people: Person[]; duplicates: number } {
  return once(contacts.map(({ email, fields }) => ({
    email,
    fields: Object.fromEntries(Object.entries(parseFields(fields)).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, String(v)])),
    ok: isAddress(email),
  })));
}

/** Their website, from their details or their own address. */
export function websiteOf({ email, fields }: Person): string {
  const known = [fields.store_url, fields.domain_url, fields.website, fields.domain, fields.store_name].find((v) => v && /^(https?:\/\/)?[^\s/]+\.[^\s/]{2,}/i.test(v.trim()))?.trim();
  const site = known || (isAddress(email) && !isFreeMail(email) ? domainOf(email) : '');
  return !site ? '' : /^https?:\/\//i.test(site) ? site : `https://${site}`;
}

/** The people as a spreadsheet file. */
export function asCsv(people: Person[], extra: (person: Person) => Record<string, string> = () => ({})): string {
  const rows = people.map((p) => ({ email: p.email, ...extra(p), ...p.fields }));
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  // A cell that starts like a formula would run in a spreadsheet.
  const cell = (value = '') => { const safe = /^[=+\-@\t]/.test(value) ? `'${value}` : value; return /[",;\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
  return [headers.join(','), ...rows.map((row) => headers.map((h) => cell((row as Record<string, string>)[h])).join(','))].join('\r\n');
}

/** The people the way you'd paste them: a table if there is more to know than their names. */
export function asText(people: Person[]): string {
  if (people.some((p) => Object.keys(p.fields).some((field) => field !== 'first_name'))) return asCsv(people);
  return people.map(({ email, fields }) => (fields.first_name ? `${fields.first_name} <${email}>` : email)).join('\n');
}
