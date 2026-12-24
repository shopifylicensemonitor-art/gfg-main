import { memo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { MoreHorizontal } from 'lucide-react';
import { ADMIN_ITEM, ALL_APP_ITEMS, PUBLIC_LINKS, visibleGroups, type NavItem } from '@/lib/navigation';
import { mobileTabs, usePreferences } from '@/lib/preferences';
import { useCurrentUser } from '@/lib/currentUser';
import { Sheet } from '@/components/ui/sheet';

const isUnder = (path: string, base: string) => path === base || path.startsWith(base + '/');

const tabClass = (active: boolean) =>
  `flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-0.5 py-1.5 relative transition-[color,transform] active:scale-95 ${active ? 'text-link' : 'text-muted-foreground'}`;

function TabInner({ icon: Icon, label, active }: { icon: NavItem['icon']; label: string; active: boolean }) {
  return (
    <>
      {active && <span className="absolute top-1 left-1/2 -translate-x-1/2 w-5 h-0.5 bg-link rounded-full" />}
      <Icon className={`h-5 w-5 ${active ? 'scale-110' : ''}`} />
      <span className={`whitespace-nowrap text-[12px] leading-tight ${active ? 'font-bold' : 'font-medium'}`}>{label}</span>
    </>
  );
}

export const MobileBottomNav = memo(function MobileBottomNav() {
  const location = useLocation();
  const currentPath = location.pathname;
  const [showMore, setShowMore] = useState(false);
  const me = useCurrentUser();
  const prefs = usePreferences();
  const tabPaths = mobileTabs(prefs);
  const tabs = tabPaths.map(path => ALL_APP_ITEMS.find(i => i.path === path)).filter(Boolean) as NavItem[];
  const groups = visibleGroups(prefs.hidden_nav);
  const isMoreActive = !tabPaths.some(t => isUnder(currentPath, t));

  const tile = (item: NavItem) => {
    const Icon = item.icon;
    const isActive = isUnder(currentPath, item.path);
    return (
      <Link
        key={item.path}
        to={item.path}
        onClick={() => setShowMore(false)}
        className={`flex flex-col items-center gap-1.5 py-3 px-2 rounded-xl transition-[color,transform] active:scale-95 ${
          isActive ? 'bg-primary/10 text-link' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
        }`}
      >
        <Icon className="h-5 w-5" />
        <span className="text-[12px] font-medium leading-tight text-center">{item.short || item.label}</span>
      </Link>
    );
  };

  return (
    <>
      <Sheet open={showMore} onOpenChange={setShowMore} title="All pages" desktop="center">
        <div className="space-y-4 pb-[var(--safe-area-bottom)]">
          {groups.map(group => (
            <section key={group.id}>
              <p className="px-1 pb-1 text-xs font-medium text-muted-foreground">{group.label}</p>
              <div className="grid grid-cols-4 gap-1">{group.items.map(tile)}</div>
            </section>
          ))}
          {me?.is_admin && (
            <section>
              <p className="px-1 pb-1 text-xs font-medium text-muted-foreground">Platform</p>
              <div className="grid grid-cols-4 gap-1">{tile(ADMIN_ITEM)}</div>
            </section>
          )}
          <section className="border-t border-border pt-3">
            <p className="px-1 pb-1 text-xs font-medium text-muted-foreground">About & legal</p>
            <div className="flex flex-wrap gap-x-4 px-1">
              {PUBLIC_LINKS.map(item => (
                <Link key={item.path} to={item.path} onClick={() => setShowMore(false)} className="flex items-center text-sm text-muted-foreground hover:text-foreground">
                  {item.label}
                </Link>
              ))}
            </div>
          </section>
        </div>
      </Sheet>

      <nav aria-label="Main" className="mobile-tabs fixed bottom-0 left-0 right-0 z-[80] lg:hidden">
        <div className="bg-card/95 backdrop-blur-md border-t border-border shadow-[0_-4px_20px_rgba(0,0,0,0.1)]">
          <div className="flex items-stretch justify-around px-1">
            {tabs.map(tab => {
              const isActive = isUnder(currentPath, tab.path);
              return (
                <Link key={tab.path} to={tab.path} className={tabClass(isActive)} aria-current={isActive ? 'page' : undefined}>
                  <TabInner icon={tab.icon} label={tab.short || tab.label} active={isActive} />
                </Link>
              );
            })}
            <button type="button" onClick={() => setShowMore(true)} className={tabClass(isMoreActive)} aria-haspopup="dialog">
              <TabInner icon={MoreHorizontal} label="More" active={isMoreActive} />
            </button>
          </div>
          <div className="h-[env(safe-area-inset-bottom,0px)] bg-card/95" />
        </div>
      </nav>
    </>
  );
});
