import * as React from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  /** Value to sort by; the column is sortable when given. */
  sortValue?: (row: T) => string | number | null | undefined;
  align?: "left" | "right";
  /** Header hidden visually (e.g. the actions column). */
  srOnlyHeader?: boolean;
  /** For the heading and the cells, e.g. "hidden lg:table-cell". */
  className?: string;
}

export interface DataListProps<T> {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string | number;
  /** How one row looks as a card on phones. */
  renderCard: (row: T) => React.ReactNode;
  onRowClick?: (row: T) => void;
  /** The card has its own link and buttons, so it isn't one big button. */
  cardHasActions?: boolean;
  initialSort?: { key: string; dir: "asc" | "desc" };
  /** Where the table takes over: tablets, or wide screens for a table with much in it. */
  tableFrom?: "md" | "xl";
  /** Shown instead of the list when there are no rows. */
  empty?: React.ReactNode;
  caption?: string;
  className?: string;
}

/**
 * Data list: cards on phones, a table with sortable columns from tablet up
 * (or from 1280px, with the cards two by two in between).
 * The same rows and the same sort order feed both.
 */
export function DataList<T>({
  rows, columns, rowKey, renderCard, onRowClick, cardHasActions = false, initialSort, tableFrom = "md", empty, caption, className,
}: DataListProps<T>) {
  const [sort, setSort] = React.useState(initialSort ?? null);

  const sorted = React.useMemo(() => {
    if (!sort) return rows;
    const col = columns.find((c) => c.key === sort.key);
    if (!col?.sortValue) return rows;
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const va = col.sortValue!(a);
      const vb = col.sortValue!(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * dir;
      return String(va).localeCompare(String(vb), undefined, { numeric: true, sensitivity: "base" }) * dir;
    });
  }, [rows, columns, sort]);

  if (rows.length === 0 && empty) return <>{empty}</>;

  const toggle = (key: string) =>
    setSort((s) => (s && s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));

  return (
    <div className={className}>
      <ul className={cn("grid grid-cols-1 gap-2", tableFrom === "xl" ? "md:grid-cols-2 md:gap-3 xl:hidden" : "md:hidden")} aria-label={caption}>
        {sorted.map((row) => (
          <li key={rowKey(row)} className="min-w-0">
            {onRowClick && !cardHasActions ? (
              <button
                type="button"
                onClick={() => onRowClick(row)}
                className="block h-full w-full rounded-xl border border-border bg-card p-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {renderCard(row)}
              </button>
            ) : (
              <div className="h-full rounded-xl border border-border bg-card p-3">{renderCard(row)}</div>
            )}
          </li>
        ))}
      </ul>

      <div className={cn("hidden overflow-x-auto rounded-xl border border-border bg-card", tableFrom === "xl" ? "xl:block" : "md:block")}>
        <table className="w-full text-sm">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr className="border-b border-border">
              {columns.map((c) => {
                const active = sort?.key === c.key;
                const ariaSort = active ? (sort!.dir === "asc" ? "ascending" : "descending") : "none";
                const Icon = !active ? ArrowUpDown : sort!.dir === "asc" ? ArrowUp : ArrowDown;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    aria-sort={c.sortValue ? ariaSort : undefined}
                    className={cn("px-4 py-2.5 text-xs font-medium text-muted-foreground", c.align === "right" ? "text-right" : "text-left", c.className)}
                  >
                    {c.srOnlyHeader ? (
                      <span className="sr-only">{c.header}</span>
                    ) : c.sortValue ? (
                      <button
                        type="button"
                        onClick={() => toggle(c.key)}
                        className={cn("-my-2 inline-flex min-h-9 items-center gap-1 rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", active && "text-foreground")}
                      >
                        {c.header}
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : c.header}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {sorted.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={cn(onRowClick && "cursor-pointer hover:bg-muted/40")}
              >
                {columns.map((c) => (
                  <td key={c.key} className={cn("density-cell px-4 py-3 align-middle", c.align === "right" && "text-right tabular-nums", c.className)}>
                    {c.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
