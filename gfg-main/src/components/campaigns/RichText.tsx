import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ClipboardEvent, type ComponentType, type KeyboardEvent, type ReactNode } from 'react';
import { Bold, Italic, Link2, List, ListOrdered } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cleanHtml, hasText } from '@/lib/emailHtml';
import { cn } from '@/lib/utils';

export interface RichTextHandle {
  /** Put this where the cursor is, or at the end if it was never there. */
  insert: (html: string) => void;
}

interface RichTextProps {
  id: string;
  label: string;
  value: string;
  onChange: (html: string) => void;
  onFocus?: () => void;
  placeholder?: string;
  /** More to insert, on the same line as the buttons. */
  tools?: ReactNode;
}

const FORMATS: { command: string; label: string; icon: ComponentType }[] = [
  { command: 'bold', label: 'Bold', icon: Bold },
  { command: 'italic', label: 'Italic', icon: Italic },
  { command: 'insertUnorderedList', label: 'Bulleted list', icon: List },
  { command: 'insertOrderedList', label: 'Numbered list', icon: ListOrdered },
];
const EMPTY_LINE = '<p><br></p>';

/** "shop.com" as a full address; an email address opens a new email. */
function fullAddress(typed: string): string {
  const text = typed.trim();
  if (!text || /^(https?:|mailto:|tel:|#|\{\{)/i.test(text)) return text;
  return /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(text) ? `mailto:${text}` : `https://${text}`;
}

const toolClass = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-control md:h-10 md:w-10 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-primary/15 aria-pressed:text-foreground [&_svg]:h-4 [&_svg]:w-4';
/** Buttons leave the cursor (and a phone's keyboard) where it is. */
const keepCursor = (e: { preventDefault: () => void }) => e.preventDefault();

/** A box to write an email in: bold, italic, links and lists, and nothing a mail app would trip over. */
export const RichText = forwardRef<RichTextHandle, RichTextProps>(function RichText({ id, label, value, onChange, onFocus, placeholder, tools }, ref) {
  const box = useRef<HTMLDivElement>(null);
  const shown = useRef<string | null>(null);
  const cursor = useRef<Range | null>(null);
  const [active, setActive] = useState<string[]>([]);
  const [link, setLink] = useState<{ address: string; existing: boolean } | null>(null);

  // Text from elsewhere (a template, AI, Undo) replaces what's in the box. What you type is already there.
  useLayoutEffect(() => {
    if (!box.current || value === shown.current) return;
    box.current.innerHTML = cleanHtml(value);
    shown.current = value;
    cursor.current = null;
  }, [value]);

  // Remember where the cursor is, and which buttons are on there.
  useEffect(() => {
    const look = () => {
      const selection = document.getSelection();
      if (!selection?.rangeCount || !box.current?.contains(selection.anchorNode)) return;
      cursor.current = selection.getRangeAt(0).cloneRange();
      setActive(FORMATS.map((f) => f.command).filter((command) => document.queryCommandState?.(command)));
    };
    document.addEventListener('selectionchange', look);
    return () => document.removeEventListener('selectionchange', look);
  }, []);

  const report = () => {
    const html = cleanHtml(box.current!.innerHTML);
    shown.current = hasText(html) ? html : '';
    onChange(shown.current);
  };

  const backToCursor = useCallback(() => {
    const el = box.current!;
    el.focus();
    const selection = document.getSelection();
    if (!selection) return;
    let range = cursor.current;
    if (!range || !el.contains(range.startContainer)) {
      range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
    }
    selection.removeAllRanges();
    selection.addRange(range);
  }, []);

  /** Lets the browser do the edit, so its own undo (Ctrl+Z) works. */
  const command = useCallback((name: string, argument?: string) => {
    backToCursor();
    document.execCommand?.(name, false, argument);
  }, [backToCursor]);

  useImperativeHandle(ref, () => ({ insert: (html) => command('insertHTML', html) }), [command]);

  /** Every line is a paragraph, also the first one. */
  const startWithLine = () => {
    const el = box.current!;
    if (el.childNodes.length > 0 && el.innerHTML !== '<br>') return;
    el.innerHTML = EMPTY_LINE;
    document.getSelection()?.collapse(el.firstChild, 0);
  };

  const paste = (e: ClipboardEvent) => {
    e.preventDefault();
    const html = e.clipboardData.getData('text/html');
    if (html) document.execCommand?.('insertHTML', false, cleanHtml(html));
    else document.execCommand?.('insertText', false, e.clipboardData.getData('text/plain'));
  };

  const linkAtCursor = () => {
    const at = cursor.current?.startContainer;
    return (at instanceof Element ? at : at?.parentElement)?.closest('a') ?? null;
  };
  const askLink = () => {
    const existing = linkAtCursor();
    setLink({ address: existing?.getAttribute('href') || '', existing: Boolean(existing) });
  };
  const applyLink = (typed: string) => {
    const address = fullAddress(typed);
    const existing = linkAtCursor();
    if (existing) {
      cursor.current = document.createRange();
      cursor.current.selectNodeContents(existing);
    }
    setLink(null);
    if (!address) return command('unlink');
    if (cursor.current && !cursor.current.collapsed) return command('createLink', address);
    const a = document.createElement('a');
    a.href = address;
    a.textContent = address.replace(/^(https?:\/\/|mailto:)/i, '');
    command('insertHTML', a.outerHTML);
  };

  const keys = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); askLink(); }
  };

  return (
    <div>
      {/* Stays in reach while a long email scrolls by. */}
      <div className="sticky top-14 z-10 border-b border-border bg-card lg:top-16">
        <div role="toolbar" aria-label="Formatting and inserts" className="flex items-center gap-0.5 overflow-x-auto px-1.5 py-1 [scrollbar-width:none] md:flex-wrap [&::-webkit-scrollbar]:hidden">
          {FORMATS.map(({ command: name, label: text, icon: Icon }) => (
            <button key={name} type="button" aria-label={text} title={text} aria-pressed={active.includes(name)} onMouseDown={keepCursor} onClick={() => command(name)} className={toolClass}><Icon /></button>
          ))}
          <button type="button" aria-label="Link" title="Link (Ctrl+K)" onMouseDown={keepCursor} onClick={askLink} className={toolClass}><Link2 /></button>
          {tools}
        </div>
        {link && (
          <form className="flex items-center gap-2 border-t border-border px-2 py-2" onSubmit={(e) => { e.preventDefault(); applyLink(link.address); }}>
            <Input autoFocus aria-label="Link address" placeholder="shop.com/offer" inputMode="url" autoCapitalize="none" value={link.address} onChange={(e) => setLink({ ...link, address: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') { setLink(null); backToCursor(); } }} />
            <Button type="submit" size="sm">{link.existing ? 'Change' : 'Add link'}</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => (link.existing ? applyLink('') : setLink(null))}>{link.existing ? 'Remove' : 'Cancel'}</Button>
          </form>
        )}
      </div>
      <div className="relative">
        {!value && placeholder && <p aria-hidden="true" className="pointer-events-none absolute inset-x-3 top-3 text-[15px] leading-[1.55] text-muted-foreground">{placeholder}</p>}
        <div
          ref={box}
          id={id}
          role="textbox"
          aria-multiline="true"
          aria-label={label}
          translate="no"
          contentEditable
          suppressContentEditableWarning
          className={cn('rich-text min-h-[220px] px-3 py-3 text-foreground outline-none')}
          onFocus={() => { document.execCommand?.('defaultParagraphSeparator', false, 'p'); startWithLine(); onFocus?.(); }}
          onInput={() => { startWithLine(); report(); }}
          onPaste={paste}
          onKeyDown={keys}
          onDrop={(e) => { if (e.dataTransfer.files.length > 0) e.preventDefault(); }}
        />
      </div>
    </div>
  );
});
