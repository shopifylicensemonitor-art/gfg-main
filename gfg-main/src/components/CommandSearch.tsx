import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Command } from 'cmdk';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { FileText, Layout, Mail, RefreshCw, Search, Users } from 'lucide-react';
import { api, type SearchResults } from '@/api';
import { ADMIN_ITEM, ALL_APP_ITEMS, CREATE_ACTIONS, type NavItem } from '@/lib/navigation';
import { useCurrentUser } from '@/lib/currentUser';
import { StatusPill, statusOf } from '@/components/ui/status-pill';

const EMPTY: SearchResults = { campaigns: [], lists: [], contacts: [], templates: [] };

const itemClass =
  'flex cursor-pointer items-center gap-3 rounded-control px-3 py-2.5 text-sm text-foreground aria-selected:bg-muted data-[disabled=true]:opacity-50';
const groupClass =
  '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground';

/**
 * Search: pages and actions straight away, your campaigns, lists, contacts and
 * templates once you type two letters. Ctrl+K or ⌘K opens it from anywhere.
 */
export function CommandSearch({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate();
  const me = useCurrentUser();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<SearchResults>(EMPTY);
  const [loading, setLoading] = useState(false);

  // Keyboard shortcut.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  useEffect(() => { if (!open) { setQ(''); setResults(EMPTY); } }, [open]);

  // Ask the server after a short pause in typing.
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setResults(EMPTY); setLoading(false); return; }
    setLoading(true);
    let stale = false;
    const t = setTimeout(async () => {
      try {
        const r = await api.search(term);
        if (!stale) setResults(r);
      } catch {
        if (!stale) setResults(EMPTY);
      } finally {
        if (!stale) setLoading(false);
      }
    }, 200);
    return () => { stale = true; clearTimeout(t); };
  }, [q]);

  const pages = useMemo(() => {
    const all: NavItem[] = me?.is_admin ? [...ALL_APP_ITEMS, ADMIN_ITEM] : ALL_APP_ITEMS;
    const term = q.trim().toLowerCase();
    if (!term) return all;
    return all.filter((p) => `${p.label} ${p.short || ''} ${p.description || ''}`.toLowerCase().includes(term));
  }, [q, me?.is_admin]);

  const actions = useMemo(() => {
    const term = q.trim().toLowerCase();
    return term ? CREATE_ACTIONS.filter((a) => a.label.toLowerCase().includes(term)) : CREATE_ACTIONS;
  }, [q]);

  const go = (to: string) => { onOpenChange(false); navigate(to); };
  const found = results.campaigns.length + results.lists.length + results.contacts.length + results.templates.length;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[95] bg-black/60 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          className="fixed inset-x-0 top-0 z-[96] mx-auto flex max-h-[100dvh] w-full flex-col overflow-hidden border-b border-border bg-card shadow-2xl outline-none pt-[var(--safe-area-top)] sm:top-[12vh] sm:max-h-[70vh] sm:max-w-xl sm:rounded-xl sm:border sm:pt-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-top-2"
        >
          <DialogPrimitive.Title className="sr-only">Search</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">Find pages, campaigns, contact lists, contacts and templates.</DialogPrimitive.Description>
          <Command shouldFilter={false} label="Search" className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center gap-2 border-b border-border px-4">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
              <Command.Input
                value={q}
                onValueChange={setQ}
                placeholder="Search campaigns, contacts, pages…"
                className="h-14 w-full bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground sm:h-12 sm:text-sm"
              />
              <DialogPrimitive.Close className="shrink-0 rounded-control px-2 py-1 text-sm text-muted-foreground hover:bg-muted hover:text-foreground sm:hidden">
                Cancel
              </DialogPrimitive.Close>
              <kbd className="hidden shrink-0 rounded border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground sm:inline">Esc</kbd>
            </div>
            <Command.List className="min-h-0 flex-1 overflow-y-auto p-2">
              {q.trim().length >= 2 && !loading && found === 0 && pages.length === 0 && actions.length === 0 && (
                <p className="px-3 py-8 text-center text-sm text-muted-foreground">Nothing found for “{q.trim()}”.</p>
              )}
              {loading && <p className="px-3 py-2 text-xs text-muted-foreground" role="status">Searching…</p>}

              {results.campaigns.length > 0 && (
                <Command.Group heading="Campaigns" className={groupClass}>
                  {results.campaigns.map((c) => (
                    <Command.Item key={`c${c.id}`} value={`campaign-${c.id}`} onSelect={() => go(`/campaigns?open=${c.id}`)} className={itemClass}>
                      <RefreshCw className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{c.name}</span>
                      <StatusPill status={statusOf(c.status)} />
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              {results.lists.length > 0 && (
                <Command.Group heading="Contact lists" className={groupClass}>
                  {results.lists.map((l) => (
                    <Command.Item key={`l${l.list_name}`} value={`list-${l.list_name}`} onSelect={() => go(`/contacts?list=${encodeURIComponent(l.list_name)}`)} className={itemClass}>
                      <Users className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{l.list_name}</span>
                      <span className="text-xs tabular-nums text-muted-foreground">{l.count.toLocaleString()}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              {results.contacts.length > 0 && (
                <Command.Group heading="Contacts" className={groupClass}>
                  {results.contacts.map((c) => (
                    <Command.Item key={`p${c.id}`} value={`contact-${c.id}`} onSelect={() => go(`/contacts?list=${encodeURIComponent(c.list_name)}`)} className={itemClass}>
                      <Mail className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{c.email}</span>
                      <span className="max-w-[40%] truncate text-xs text-muted-foreground">{c.list_name}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              {results.templates.length > 0 && (
                <Command.Group heading="Templates" className={groupClass}>
                  {results.templates.map((t) => (
                    <Command.Item key={`t${t.id}`} value={`template-${t.id}`} onSelect={() => go('/templates')} className={itemClass}>
                      <Layout className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{t.name}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {actions.length > 0 && (
                <Command.Group heading="Create" className={groupClass}>
                  {actions.map((a) => (
                    <Command.Item key={a.to} value={`action-${a.to}`} onSelect={() => go(a.to)} className={itemClass}>
                      <a.icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="flex-1">{a.label}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              {pages.length > 0 && (
                <Command.Group heading="Pages" className={groupClass}>
                  {pages.map((p) => (
                    <Command.Item key={p.path} value={`page-${p.path}`} onSelect={() => go(p.path)} className={itemClass}>
                      <p.icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="flex-1">{p.label}</span>
                      {p.description && <span className="hidden truncate text-xs text-muted-foreground sm:inline">{p.description}</span>}
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              {q.trim().length === 1 && (
                <p className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground"><FileText className="h-3.5 w-3.5" />Type one more letter to search your data.</p>
              )}
            </Command.List>
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
