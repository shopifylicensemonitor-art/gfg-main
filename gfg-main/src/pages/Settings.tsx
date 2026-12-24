import { useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { Building2, ChevronLeft, ChevronRight, Gauge, LayoutGrid, Send, Sparkles, type LucideIcon } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { SEO } from '@/components/SEO';
import { PageHeader } from '@/components/ui/page-header';
import { GeneralSettings, SendingSettings, UsageSettings } from '@/components/settings/AccountSettingsForms';
import { AISettingsPanel } from '@/components/settings/AISettingsPanel';
import { GoalSettings } from '@/components/settings/GoalSettings';
import { LayoutSettings } from '@/components/settings/LayoutSettings';
import { cn } from '@/lib/utils';

interface SectionDef {
  id: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  render: () => JSX.Element;
}

const SECTIONS: SectionDef[] = [
  { id: 'general', label: 'General', hint: 'Company name, time zone', icon: Building2, render: () => <GeneralSettings /> },
  { id: 'usage', label: 'Plan & usage', hint: 'Mailboxes, contacts, sends today', icon: Gauge, render: () => <UsageSettings /> },
  { id: 'sending', label: 'Sending', hint: 'Daily limits, goals and alarms', icon: Send, render: () => <div className="space-y-8"><SendingSettings /><GoalSettings /></div> },
  { id: 'ai', label: 'AI & rules', hint: 'Your AI service and writing rules', icon: Sparkles, render: () => <AISettingsPanel /> },
  { id: 'layout', label: 'Layout', hint: 'Theme, menu, phone tabs, home', icon: LayoutGrid, render: () => <LayoutSettings /> },
];

function useIsDesktop() {
  const query = '(min-width: 1024px)';
  const [desktop, setDesktop] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setDesktop(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return desktop;
}

/**
 * Settings. Phones: a list of sections, each opening its own screen.
 * Desktop: the sections listed on the left, the open one on the right.
 */
export default function Settings() {
  const { section } = useParams();
  const desktop = useIsDesktop();
  const current = SECTIONS.find((s) => s.id === section);

  if (section && !current) return <Navigate to="/settings" replace />;
  // Desktop always shows a section; start with General.
  if (!section && desktop) return <Navigate to="/settings/general" replace />;

  const title = current ? `${current.label} - Settings` : 'Settings';

  return (
    <AppShell>
      <SEO title={title} description="Your business details, sending limits, AI service and layout." noindex />

      {/* Phones: back to the list when a section is open */}
      {current && (
        <Link to="/settings" className="-ml-2 mb-2 inline-flex h-10 items-center gap-1 rounded-control px-2 text-sm font-medium text-muted-foreground hover:text-foreground lg:hidden">
          <ChevronLeft className="h-4 w-4" /> Settings
        </Link>
      )}
      <PageHeader title={current && !desktop ? current.label : 'Settings'} description={current && !desktop ? current.hint : 'Your business details, sending limits, AI service and layout.'} />

      <div className="mt-6 lg:grid lg:grid-cols-[220px_1fr] lg:gap-8">
        {/* Section list: the whole screen on phones (when none is open), the left column on desktop */}
        <nav aria-label="Settings sections" className={cn(current ? 'hidden lg:block' : 'block')}>
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card lg:divide-y-0 lg:rounded-none lg:border-0 lg:bg-transparent lg:space-y-1">
            {SECTIONS.map((s) => {
              const here = s.id === current?.id;
              return (
                <li key={s.id}>
                  <Link
                    to={`/settings/${s.id}`}
                    aria-current={here ? 'page' : undefined}
                    className={cn(
                      'flex items-center gap-3 px-4 py-3 transition-colors lg:rounded-control lg:px-3 lg:py-2',
                      here ? 'bg-primary/10 text-foreground' : 'text-foreground hover:bg-muted/50 lg:text-muted-foreground lg:hover:text-foreground',
                    )}
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted lg:h-auto lg:w-auto lg:bg-transparent">
                      <s.icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{s.label}</span>
                      <span className="block truncate text-xs text-muted-foreground lg:hidden">{s.hint}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 text-muted-foreground lg:hidden" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        {current && <div className="min-w-0">{current.render()}</div>}
      </div>
    </AppShell>
  );
}
