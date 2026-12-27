import { memo, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { LogoMark } from '@/components/LogoMark';
import { ThemeToggle } from '@/components/ThemeToggle';
import { ChevronLeft, ChevronRight, ChevronDown, X, Plus } from 'lucide-react';
import { ADMIN_ITEM, PUBLIC_LINKS, visibleGroups, type NavItem } from '@/lib/navigation';
import { usePreferences } from '@/lib/preferences';
import { useCurrentUser } from '@/lib/currentUser';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export const Sidebar = memo(function Sidebar({ isOpen, onClose, collapsed, onToggleCollapse }: SidebarProps) {
  const location = useLocation();
  const currentPath = location.pathname;
  const [showPublic, setShowPublic] = useState(false);
  const me = useCurrentUser();
  const prefs = usePreferences();
  const groups = visibleGroups(prefs.hidden_nav);

  // Phones and tablets: Escape closes the menu.
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const renderNavItem = (item: NavItem, small = false) => {
    const Icon = item.icon;
    const isActive = currentPath === item.path || (item.path !== '/' && currentPath.startsWith(item.path + '/'));
    return (
      <Link
        key={item.path}
        to={item.path}
        onClick={onClose}
        title={collapsed ? item.label : undefined}
        aria-current={isActive ? 'page' : undefined}
        className={`group flex items-center gap-3 rounded-lg px-3 ${small ? 'py-1.5 text-[12px]' : 'py-2 text-[13px]'} font-medium transition-colors relative ${
          isActive
            ? 'bg-primary/10 text-link font-semibold'
            : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
        } ${collapsed ? 'justify-center' : ''}`}
      >
        {isActive && <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 bg-link rounded-r-full" />}
        <Icon className={`${small ? 'h-4 w-4' : 'h-[18px] w-[18px]'} shrink-0 ${isActive ? 'text-link' : 'text-muted-foreground group-hover:text-foreground'}`} />
        {!collapsed && <span className="truncate">{item.label}</span>}
      </Link>
    );
  };

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Brand */}
      <div className={`flex items-center ${collapsed ? 'justify-center' : 'gap-3'} px-4 py-4 border-b border-sidebar-border`}>
        <LogoMark alt="Peak Xender" />
        {!collapsed && (
          <div className="flex flex-col -space-y-0.5 min-w-0">
            <span className="text-base font-bold tracking-tight text-foreground">Peak Xender</span>
            <span className="text-xs text-muted-foreground">Email outreach</span>
          </div>
        )}
      </div>

      {/* Primary action */}
      <div className="px-3 pt-4">
        <Link
          to="/campaigns/new"
          onClick={onClose}
          title={collapsed ? 'New campaign' : undefined}
          className={`flex items-center ${collapsed ? 'justify-center' : 'gap-2 px-3'} h-9 rounded-full bg-primary text-primary-foreground text-[13px] font-semibold hover:bg-primary/90 transition-colors`}
        >
          <Plus className="h-4 w-4" />
          {!collapsed && <span>New campaign</span>}
        </Link>
      </div>

      {/* Grouped navigation */}
      <nav aria-label="Main" className="flex-1 px-3 py-3 overflow-y-auto space-y-4">
        {groups.map(group => (
          <div key={group.id} className="space-y-0.5">
            {collapsed ? (
              <div className="mx-3 mb-1 border-t border-sidebar-border first:hidden" />
            ) : (
              <p className="px-3 pb-1 text-xs font-medium text-muted-foreground">{group.label}</p>
            )}
            {group.items.map(item => renderNavItem(item))}
          </div>
        ))}
        {me?.is_admin && <div className="space-y-0.5">{renderNavItem(ADMIN_ITEM)}</div>}

        {/* Public pages, folded away */}
        <div className="pt-2 border-t border-sidebar-border space-y-0.5">
          {!collapsed && (
            <button
              type="button"
              onClick={() => setShowPublic(v => !v)}
              aria-expanded={showPublic}
              className="flex min-h-11 w-full items-center justify-between px-3 py-1.5 text-xs lg:min-h-0 font-medium text-muted-foreground hover:text-foreground"
            >
              About & legal
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showPublic ? 'rotate-180' : ''}`} />
            </button>
          )}
          {(showPublic || collapsed) && PUBLIC_LINKS.map(item => renderNavItem(item, true))}
        </div>
      </nav>

      {/* Footer */}
      <div className="border-t border-sidebar-border px-3 py-3">
        <div className={`flex items-center ${collapsed ? 'justify-center' : 'justify-between'} px-2`}>
          <ThemeToggle />
          {!collapsed && <span className="text-xs tabular-nums text-muted-foreground">v3.5.0</span>}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside
        className={`hidden lg:flex flex-col fixed left-0 top-0 h-screen bg-sidebar border-r border-sidebar-border z-40 transition-[width] duration-200 ${
          collapsed ? 'w-[68px]' : 'w-64'
        }`}
      >
        {sidebarContent}
        <button
          onClick={onToggleCollapse}
          className="absolute -right-3 top-7 h-6 w-6 rounded-full border border-sidebar-border bg-sidebar flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors z-50 shadow-sm"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronLeft className="h-3 w-3" />}
        </button>
      </aside>

      {/* Mobile drawer */}
      {isOpen && (
        <>
          <div className="fixed inset-0 bg-black/60 z-[90] lg:hidden animate-fade-in" onClick={onClose} />
          <aside role="dialog" aria-label="Menu" className="fixed left-0 top-0 h-dvh w-72 bg-sidebar border-r border-sidebar-border z-[91] pb-[var(--safe-area-bottom)] pt-[var(--safe-area-top)] lg:hidden animate-slide-in shadow-2xl">
            <button
              onClick={onClose}
              aria-label="Close menu"
              className="absolute right-2 top-3 flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
            {sidebarContent}
          </aside>
        </>
      )}
    </>
  );
});
