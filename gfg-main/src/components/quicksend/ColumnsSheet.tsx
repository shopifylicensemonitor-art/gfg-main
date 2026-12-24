import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Sheet } from '@/components/ui/sheet';
import { normalizeHeaderKey, type ParsedCSV } from '@/lib/csvParser';
import { fieldLabel } from '@/lib/personalise';
import type { Columns } from '@/lib/quickPeople';

const USUAL = ['email', 'first_name', 'store_name', 'niche', 'pain_point'];
const label = (field: string) => (field === 'email' ? 'Email address' : fieldLabel(field));

interface ColumnsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  table: ParsedCSV;
  columns: Columns;
  onSave: (columns: Columns) => void;
}

/** Says what each column of a spreadsheet is, so its placeholders can be filled. */
export function ColumnsSheet({ open, onOpenChange, table, columns, onSave }: ColumnsSheetProps) {
  const id = useId();
  const [chosen, setChosen] = useState(columns);
  useEffect(() => { if (open) setChosen(columns); }, [open, columns]);
  const hasEmail = Object.values(chosen).includes('email');

  // One column per placeholder: the one that had it lets go.
  const choose = (header: string, field: string) => setChosen((now) => ({
    ...Object.fromEntries(Object.entries(now).map(([h, f]) => [h, field !== 'skip' && f === field ? 'skip' : f])), [header]: field,
  }));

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
        {table.headers.map((header, i) => {
          const own = normalizeHeaderKey(header);
          const example = table.rows.find((row) => row[header])?.[header];
          const options = [...new Set([...USUAL, own, chosen[header]].filter((f) => f && f !== 'skip'))];
          return (
            <div key={header} className="grid gap-1.5 sm:grid-cols-2 sm:items-center sm:gap-4">
              <label htmlFor={`${id}-${i}`} className="min-w-0">
                <span className="block truncate text-sm font-medium text-foreground">{header}</span>
                <span className="block truncate text-xs text-muted-foreground">{example ? `Like “${example}”` : 'Empty'}</span>
              </label>
              <Select id={`${id}-${i}`} value={chosen[header] || 'skip'} onChange={(e) => choose(header, e.target.value)}>
                {options.map((field) => <option key={field} value={field}>{label(field)}</option>)}
                <option value="skip">Leave out</option>
              </Select>
            </div>
          );
        })}
      </div>
    </Sheet>
  );
}
