import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';

/** A search box that asks once you pause typing. */
export function SearchField({ label, start = '', onSearch }: { label: string; start?: string; onSearch: (q: string) => void }) {
  const [typed, setTyped] = useState(start);
  useEffect(() => {
    const timer = setTimeout(() => onSearch(typed.trim()), 300);
    return () => clearTimeout(timer);
  }, [typed, onSearch]);
  return (
    <div className="relative">
      <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={label} aria-label={label} className="pl-9" />
    </div>
  );
}
