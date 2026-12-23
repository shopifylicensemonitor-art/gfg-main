import {
  LayoutDashboard, Send, Users, Layout, Inbox, BarChart3, HelpCircle,
  Shield, Scale, Building2, Mail, Home, RefreshCw, Upload, Settings, AtSign, ScrollText, UserCircle, ShieldCheck,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  path: string;
  label: string;
  /** Shorter label for tight spaces (mobile tabs). */
  short?: string;
  icon: LucideIcon;
  description?: string;
}

export interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

/**
 * The app's single map of pages, grouped by what you are doing.
 * Sidebar, mobile menu and page headers all read from here.
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    id: 'overview',
    label: 'Overview',
    items: [
      { path: '/dashboard', label: 'Dashboard', short: 'Home', icon: LayoutDashboard, description: 'Today at a glance' },
    ],
  },
  {
    id: 'outreach',
    label: 'Outreach',
    items: [
      { path: '/campaigns', label: 'Campaigns', icon: RefreshCw, description: 'Sequences, follow-ups and launches' },
      { path: '/send', label: 'Quick Send', short: 'Send', icon: Send, description: 'Send one-off emails now' },
      { path: '/inbox', label: 'Inbox & Replies', short: 'Inbox', icon: Inbox, description: 'Prospect replies in one place' },
    ],
  },
  {
    id: 'audience',
    label: 'Audience',
    items: [
      { path: '/contacts', label: 'Contacts', icon: Users, description: 'Import, verify and clean lists' },
      { path: '/templates', label: 'Templates', icon: Layout, description: 'Reusable emails' },
    ],
  },
  {
    id: 'senders',
    label: 'Senders',
    items: [
      { path: '/accounts', label: 'Sender Accounts', short: 'Senders', icon: AtSign, description: 'Mailboxes, pace and limits' },
    ],
  },
  {
    id: 'insights',
    label: 'Insights & settings',
    items: [
      { path: '/tracker', label: 'Send Tracker', short: 'Tracker', icon: BarChart3, description: 'Emails sent through mailto links and BCC batches' },
      { path: '/logs', label: 'Send Logs', short: 'Logs', icon: ScrollText, description: 'Every send, attempt and error' },
      { path: '/settings', label: 'Settings', icon: Settings, description: 'Business, sending, AI and layout' },
      { path: '/account', label: 'Your account', short: 'Account', icon: UserCircle, description: 'Profile, usage, devices and your data' },
    ],
  },
];

/** Shown only to platform admins (the server checks too). */
export const ADMIN_ITEM: NavItem = { path: '/admin', label: 'Platform admin', short: 'Admin', icon: ShieldCheck, description: 'Accounts, usage and limits' };

/** Public pages: kept, but out of the way in the app. */
export const PUBLIC_LINKS: NavItem[] = [
  { path: '/', label: 'Home page', icon: Home },
  { path: '/help', label: 'Guide', icon: HelpCircle },
  { path: '/about', label: 'About', icon: Building2 },
  { path: '/contact', label: 'Contact', icon: Mail },
  { path: '/privacy', label: 'Privacy', icon: Shield },
  { path: '/terms', label: 'Terms', icon: Scale },
];

/** Bottom tabs on phones; everything else lives under More. */
export const MOBILE_TABS = ['/dashboard', '/campaigns', '/inbox', '/contacts'];

export const ALL_APP_ITEMS: NavItem[] = NAV_GROUPS.flatMap(g => g.items);

export function findNavItem(path: string): NavItem | undefined {
  return ALL_APP_ITEMS.find(i => i.path === path) ?? (path === ADMIN_ITEM.path ? ADMIN_ITEM : undefined) ?? PUBLIC_LINKS.find(i => i.path === path);
}

/** The menu without the pages you hid in Settings → Layout (empty groups drop out). */
export function visibleGroups(hidden: string[] = []): NavGroup[] {
  const off = new Set(hidden.filter((p) => p !== '/dashboard' && p !== '/settings' && p !== '/account'));
  return NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => !off.has(i.path)) })).filter((g) => g.items.length > 0);
}

export function groupOf(path: string): NavGroup | undefined {
  return NAV_GROUPS.find(g => g.items.some(i => i.path === path));
}

/** What the + button (phones) and search offer to create. */
export interface CreateAction {
  label: string;
  hint: string;
  icon: LucideIcon;
  to: string;
}

export const CREATE_ACTIONS: CreateAction[] = [
  { label: 'New campaign', hint: 'A sequence with follow-ups', icon: RefreshCw, to: '/campaigns?new=1' },
  { label: 'Quick send', hint: 'Email a few people now', icon: Send, to: '/send' },
  { label: 'Import contacts', hint: 'Upload a CSV or paste emails', icon: Upload, to: '/contacts?import=1' },
];
