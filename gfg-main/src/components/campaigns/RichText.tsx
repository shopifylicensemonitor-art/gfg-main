import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ClipboardEvent, type ComponentType, type KeyboardEvent, type ReactNode } from 'react';
import { AlignCenter, AlignLeft, AlignRight, Bold, Italic, Link2, List, ListOrdered, RemoveFormatting, Strikethrough, Type, Underline } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { cleanHtml, hasColour, hasText } from '@/lib/emailHtml';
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
  className?: string;
}

const FORMATS: { command: string; label: string; icon: ComponentType }[] = [
  { command: 'bold', label: 'Bold', icon: Bold },
  { command: 'italic', label: 'Italic', icon: Italic },
  { command: 'underline', label: 'Underline', icon: Underline },
  { command: 'insertUnorderedList', label: 'Bulleted list', icon: List },
  { command: 'insertOrderedList', label: 'Numbered list', icon: ListOrdered },
];
/** Fonts every mail app has; others fall back to something else at the reader's end. */
const FONTS = [
  ['Arial', 'Arial, Helvetica, sans-serif'], ['Georgia', 'Georgia, serif'], ['Tahoma', 'Tahoma, Geneva, sans-serif'],
  ['Times New Roman', '"Times New Roman", Times, serif'], ['Trebuchet MS', '"Trebuchet MS", Helvetica, sans-serif'], ['Verdana', 'Verdana, Geneva, sans-serif'], ['Courier New', '"Courier New", Courier, monospace'],
];
const SIZES = [['Small', '2'], ['Normal', '3'], ['Large', '5'], ['Very large', '6']];
/** Readable on the white most mail apps use. */
const INKS = [['Black', '#000000'], ['Grey', '#5f5f64'], ['Red', '#b42318'], ['Orange', '#b54708'], ['Green', '#067647'], ['Teal', '#0b6577'], ['Navy', '#0b3550'], ['Plum', '#86198f']];
const MARKERS = [['Yellow', '#fff2a8'], ['Green', '#cdf3d8'], ['Aqua', '#c8eef5'], ['Pink', '#ffd9e2'], ['None', 'transparent']];
const MORE: { command: string; label: string; icon: ComponentType; look?: boolean }[] = [
  { command: 'strikeThrough', label: 'Strikethrough', icon: Strikethrough },
  { command: 'justifyLeft', label: 'Align left', icon: AlignLeft, look: true },
  { command: 'justifyCenter', label: 'Centre', icon: AlignCenter, look: true },
  { command: 'justifyRight', label: 'Align right', icon: AlignRight, look: true },
  { command: 'removeFormat', label: 'Clear formatting', icon: RemoveFormatting },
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

/** A box to write an email in, with nothing a mail app would trip over. Words with their own colour show on white, as readers see them. */
export const RichText = forwardRef<RichTextHandle, RichTextProps>(function RichText({ id, label, value, onChange, onFocus, placeholder, tools, className }, ref) {
  const box = useRef<HTMLDivElement>(null);
  const shown = useRef<string | null>(null);
  const cursor = useRef<Range | null>(null);
  const [active, setActive] = useState<string[]>([]);
  const [styling, setStyling] = useState(false);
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
  const command = useCallback((name: string, argument?: string, look = false) => {
    backToCursor();
    // Colours, fonts and alignment as styles; bold and the rest as plain tags.
    document.execCommand?.('styleWithCSS', false, String(look));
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
    if (html) document.execCommand?.('insertHTML', false, cleanHtml(html, { looks: false }));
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
          <button type="button" aria-label="Font, colour and alignment" title="Font, colour and alignment" aria-expanded={styling} onMouseDown={keepCursor} onClick={() => setStyling(!styling)} className={cn(toolClass, styling && 'bg-primary/15 text-foreground')}><Type /></button>
          {tools}
        </div>
        {styling && (
          <div role="group" aria-label="Font, colour and alignment" className="space-y-2 border-t border-border px-2 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <Select aria-label="Font" value="" onChange={(e) => command('fontName', e.target.value, true)} className="w-auto min-w-28 flex-1 sm:flex-none">
                <option value="" disabled>Font</option>
                {FONTS.map(([name, font]) => <option key={name} value={font}>{name}</option>)}
              </Select>
              <Select aria-label="Size" value="" onChange={(e) => command('fontSize', e.target.value, true)} className="w-auto min-w-28 flex-1 sm:flex-none">
                <option value="" disabled>Size</option>
                {SIZES.map(([name, size]) => <option key={name} value={size}>{name}</option>)}
              </Select>
              <div className="flex">
                {MORE.map(({ command: name, label: text, icon: Icon, look }) => <button key={name} type="button" aria-label={text} title={text} onMouseDown={keepCursor} onClick={() => command(name, undefined, look)} className={toolClass}><Icon /></button>)}
              </div>
            </div>
            {[{ name: 'Text', command: 'foreColor', colours: INKS }, { name: 'Highlight', command: 'hiliteColor', colours: MARKERS }].map((row) => (
              <div key={row.name} role="group" aria-label={`${row.name} colour`} className="flex flex-wrap items-center">
                <span className="w-16 text-xs text-muted-foreground">{row.name}</span>
                {row.colours.map(([name, colour]) => (
                  <button key={name} type="button" aria-label={`${row.name}: ${name}`} title={name} onMouseDown={keepCursor} onClick={() => command(row.command, colour, true)} className="group flex h-11 w-9 items-center justify-center focus-visible:outline-none md:h-9">
                    <span className={cn('h-6 w-6 rounded-full border border-foreground/30 group-hover:scale-110 group-focus-visible:ring-2 group-focus-visible:ring-ring', name === 'None' && 'bg-[linear-gradient(135deg,transparent_46%,hsl(var(--destructive))_46%_54%,transparent_54%)]')} style={name === 'None' ? undefined : { backgroundColor: colour }} />
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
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
          className={cn('rich-text min-h-[220px] rounded-b-xl px-3 py-3 text-foreground outline-none', className, hasColour(value) && 'bg-white text-black')}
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
