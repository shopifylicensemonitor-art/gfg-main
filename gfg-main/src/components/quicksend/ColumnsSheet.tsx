import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Sheet } from '@/components/ui/sheet';
import type { ParsedCSV } from '@/lib/csvParser';
import { fieldLabel } from '@/lib/personalise';
import { ownField, USUAL, type Columns } from '@/lib/quickPeople';

const label = (field: string) => (field === 'email' ? 'Email address' : fieldLabel(field));

interface ColumnsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  table: ParsedCSV;
  columns: Columns;
  /** Columns we couldn't tell, asked about first. */
  unknown?: string[];
  onSave: (columns: Columns) => void;
}

/** Says what each column of a spreadsheet is, so its placeholders can be filled. */
export function ColumnsSheet({ open, onOpenChange, table, columns, unknown = [], onSave }: ColumnsSheetProps) {
  const id = useId();
  const [chosen, setChosen] = useState(columns);
  useEffect(() => { if (open) setChosen(columns); }, [open, columns]);
  const hasEmail = Object.values(chosen).includes('email');

  const others = (header: string) => Object.entries(chosen).filter(([h]) => h !== header).map(([, field]) => field);
  // One column per placeholder: the one that had it goes back to its own name, so nothing gets lost.
  const choose = (header: string, field: string) => setChosen((now) => {
    const next = { ...now, [header]: field };
    const had = field !== 'skip' && Object.keys(now).find((h) => h !== header && now[h] === field);
    if (had) next[had] = ownField(table, had, Object.values(next));
    return next;
  });

  const row = (header: string) => {
    const field = `${id}-${table.headers.indexOf(header)}`;
    const example = table.rows.find((r) => r[header])?.[header];
    const own = ownField(table, header, others(header));
    const options = [...new Set([...USUAL, own, chosen[header]])].filter((f) => f && f !== 'skip');
    return (
      <div key={header} className="grid gap-1.5 sm:grid-cols-2 sm:items-center sm:gap-4">
        <label htmlFor={field} className="min-w-0">
          <span className="block truncate text-sm font-medium text-foreground">{header}</span>
          <span className="block truncate text-xs text-muted-foreground">{example ? `Like “${example}”` : 'Empty'}</span>
        </label>
        <Select id={field} value={chosen[header] || 'skip'} onChange={(e) => choose(header, e.target.value)}>
          {options.map((f) => <option key={f} value={f}>{f === own && !USUAL.includes(f) ? `Keep as ${label(f)}` : label(f)}</option>)}
          <option value="skip">Leave out</option>
        </Select>
      </div>
    );
  };
  const rest = table.headers.filter((h) => !unknown.includes(h));

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Check the columns"
      description="Choose what each one is. You can use it as a placeholder in your message."
      footer={<Button disabled={!hasEmail} onClick={() => { onSave(chosen); onOpenChange(false); }}>Use these columns</Button>}
    >
      <div className="space-y-4">
        {!hasEmail && <p role="alert" className="text-sm text-destructive">Choose which column has the email addresses.</p>}
        {unknown.length > 0 && (
          <section aria-label="What are these?" className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-foreground">What {unknown.length === 1 ? 'is this' : 'are these'}?</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">We couldn’t tell. Nothing is left out unless you choose to.</p>
            </div>
            {unknown.map(row)}
          </section>
        )}
        {unknown.length > 0 && rest.length > 0 && <h3 className="border-t border-border pt-4 text-sm font-semibold text-foreground">Recognised</h3>}
        {rest.map(row)}
      </div>
    </Sheet>
  );
}
