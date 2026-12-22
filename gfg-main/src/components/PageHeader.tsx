import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import { findNavItem, groupOf } from '@/lib/navigation';

interface PageHeaderProps {
  /** Defaults to the page's name in the menu. */
  title?: ReactNode;
  /** Defaults to the page's menu description. */
  description?: ReactNode;
  icon?: LucideIcon;
  /** Buttons on the right (stack under the title on phones). */
  actions?: ReactNode;
  /** Extra line under the header, e.g. a warning. */
  children?: ReactNode;
}

/**
 * Every app page opens with this: section, icon, title, one-line
 * description and the page's main actions, laid out the same everywhere.
 */
export function PageHeader({ title, description, icon, actions, children }: PageHeaderProps) {
  return (
    <header className="space-y-3 pb-4 border-b border-border/60">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <PageHeading title={title} description={description} icon={icon} />
        {actions && <div className="flex flex-wrap items-center gap-2 sm:justify-end shrink-0">{actions}</div>}
      </div>
      {children}
    </header>
  );
}

/** Section, icon, title and description: the left half of PageHeader, for pages that lay out their own actions. */
export function PageHeading({ title, description, icon }: Pick<PageHeaderProps, 'title' | 'description' | 'icon'>) {
  const { pathname } = useLocation();
  const item = findNavItem(pathname);
  const group = groupOf(pathname);
  const Icon = icon ?? item?.icon;
  return (
    <div className="flex items-start gap-3 min-w-0">
      {Icon && (
        <div className="h-10 w-10 shrink-0 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
          <Icon className="h-5 w-5" />
        </div>
      )}
      <div className="min-w-0">
        {group && (
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground/70">{group.label}</p>
        )}
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-foreground leading-tight">
          {title ?? item?.label}
        </h1>
        {(description ?? item?.description) && (
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">{description ?? item?.description}</p>
        )}
      </div>
    </div>
  );
}

interface StatCardProps {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  tone?: 'default' | 'good' | 'warn' | 'bad';
}

const toneClass: Record<NonNullable<StatCardProps['tone']>, string> = {
  default: 'text-primary bg-primary/10',
  good: 'text-emerald-500 bg-emerald-500/10',
  warn: 'text-amber-500 bg-amber-500/10',
  bad: 'text-rose-500 bg-rose-500/10',
};

/** One number with a label, the same on every page. */
export function StatCard({ label, value, hint, icon: Icon, tone = 'default' }: StatCardProps) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</p>
        <p className="text-2xl font-extrabold tracking-tight text-foreground mt-1 tabular-nums">{value}</p>
        {hint && <p className="text-[11px] text-muted-foreground mt-0.5">{hint}</p>}
      </div>
      {Icon && (
        <div className={`h-8 w-8 shrink-0 rounded-lg flex items-center justify-center ${toneClass[tone]}`}>
          <Icon className="h-4 w-4" />
        </div>
      )}
    </div>
  );
}
