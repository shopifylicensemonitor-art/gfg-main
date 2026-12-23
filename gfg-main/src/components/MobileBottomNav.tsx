import { memo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { MoreHorizontal, X } from 'lucide-react';
import { ADMIN_ITEM, ALL_APP_ITEMS, PUBLIC_LINKS, visibleGroups, type NavItem } from '@/lib/navigation';
import { mobileTabs, usePreferences } from '@/lib/preferences';
import { useCurrentUser } from '@/lib/currentUser';

const isUnder = (path: string, base: string) => path === base || path.startsWith(base + '/');


const tabClass = (active: boolean) =>
  `flex flex-col items-center justify-center gap-0.5 py-2 px-3 min-w-[64px] relative transition-all active:scale-95 ${active ? 'text-primary' : 'text-muted-foreground'}`;

function TabInner({ icon: Icon, label, active }: { icon: NavItem['icon']; label: string; active: boolean }) {
  return (
    <>
      {active && <span className="absolute top-1 left-1/2 -translate-x-1/2 w-5 h-0.5 bg-primary rounded-full" />}
      <Icon className={`h-5 w-5 ${active ? 'scale-110' : ''}`} />
      <span className={`text-[10px] leading-tight ${active ? 'font-bold' : 'font-medium'}`}>{label}</span>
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
        className={`flex flex-col items-center gap-1.5 py-3 px-2 rounded-xl transition-all active:scale-95 ${
          isActive ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
        }`}
      >
        <Icon className="h-5 w-5" />
        <span className="text-[10px] font-medium leading-tight text-center">{item.short || item.label}</span>
      </Link>
    );
  };

  return (
    <>
      {showMore && (
        <>
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[90] lg:hidden animate-fade-in" onClick={() => setShowMore(false)} />
          <div role="dialog" aria-label="All pages" className="fixed bottom-0 left-0 right-0 z-[91] lg:hidden animate-slide-up">
            <div className="bg-card border-t border-x border-border rounded-t-2xl shadow-2xl max-h-[75vh] overflow-y-auto">
              <div className="flex justify-center pt-3 pb-1">
                <div className="w-10 h-1 bg-muted-foreground/30 rounded-full" />
              </div>
              <div className="flex items-center justify-between px-5 pb-3 border-b border-border">
                <h3 className="text-sm font-bold text-foreground">All pages</h3>
                <button
                  onClick={() => setShowMore(false)}
                  aria-label="Close"
                  className="h-8 w-8 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors active:scale-95"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="p-4 space-y-4">
                {groups.map(group => (
                  <section key={group.id}>
                    <p className="text-[9px] font-bold text-muted-foreground/70 uppercase tracking-[0.2em] px-1 mb-1">{group.label}</p>
                    <div className="grid grid-cols-4 gap-1">{group.items.map(tile)}</div>
                  </section>
                ))}
                {me?.is_admin && (
                  <section>
                    <p className="text-[9px] font-bold text-muted-foreground/70 uppercase tracking-[0.2em] px-1 mb-1">Platform</p>
                    <div className="grid grid-cols-4 gap-1">{tile(ADMIN_ITEM)}</div>
                  </section>
                )}
                <section className="pt-3 border-t border-border">
                  <p className="text-[9px] font-bold text-muted-foreground/70 uppercase tracking-[0.2em] px-1 mb-1">About & legal</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-2 px-1">
                    {PUBLIC_LINKS.map(item => (
                      <Link key={item.path} to={item.path} onClick={() => setShowMore(false)} className="text-[11px] text-muted-foreground hover:text-foreground">
                        {item.label}
                      </Link>
                    ))}
                  </div>
                </section>
              </div>
              <div className="h-[env(safe-area-inset-bottom,0px)]" />
            </div>
          </div>
        </>
      )}

      <nav aria-label="Main" className="fixed bottom-0 left-0 right-0 z-[80] lg:hidden">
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
