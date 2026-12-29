import { getPreferences, setPreference } from '@/lib/preferences';
import type { Columns } from '@/lib/quickPeople';

/** What a file with people says. Spreadsheet programs' own files can't be read here. */
export async function fileText(file: File): Promise<string> {
  if (/\.(xlsx?|numbers|ods|pdf|docx?)$/i.test(file.name)) {
    throw new Error('Save it as CSV first. In Excel or Google Sheets: File, then Download or Save as, then CSV.');
  }
  return file.text();
}

/** What you said columns with these names hold, last time. */
export const rememberedColumns = () => (getPreferences().csv_mappings ?? {}) as Columns;

/** For the next file with columns of these names. The newest 100 fit. */
export function rememberColumns(columns: Columns) {
  const all = Object.entries({ ...rememberedColumns(), ...columns }).slice(-100);
  setPreference('csv_mappings', Object.fromEntries(all)).catch(() => { /* only a convenience */ });
}
