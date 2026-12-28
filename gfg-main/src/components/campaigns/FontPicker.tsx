import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { showError } from '@/hooks/use-toast';
import { setPreference, usePreferences } from '@/lib/preferences';
import { isFontName, loadFonts, onGoogleFonts, stack, STAND_IN, WEB_FONTS, type FontKind, type OwnFont } from '@/lib/webFonts';

/** Fonts every mail app has. */
const EVERYWHERE = [
  ['Arial', 'Arial, Helvetica, sans-serif'], ['Georgia', 'Georgia, serif'], ['Tahoma', 'Tahoma, Geneva, sans-serif'],
  ['Times New Roman', "'Times New Roman', Times, serif"], ['Trebuchet MS', "'Trebuchet MS', Helvetica, sans-serif"], ['Verdana', 'Verdana, Geneva, sans-serif'], ['Courier New', "'Courier New', Courier, monospace"],
];
const MOST = 20;

/** Picks a font for the chosen words: one everybody has, one from the web, or your own. */
export function FontPicker({ onPick }: { onPick: (fontFamily: string) => void }) {
  const saved = usePreferences().email_fonts;
  const own = Array.isArray(saved) ? (saved as OwnFont[]).filter((f) => f && isFontName(String(f.name)) && f.kind in STAND_IN) : [];
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<FontKind>('sans-serif');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const pick = (font: OwnFont) => {
    loadFonts([font.name]);
    onPick(stack(font));
    setNote(`Apple Mail and a few others show ${font.name}. Gmail and Outlook show ${STAND_IN[font.kind]} instead.`);
  };
  const choose = (value: string) => {
    if (value === 'add') return setAdding(true);
    const font = [...WEB_FONTS, ...own].find((f) => f.name === value);
    if (font) return pick(font);
    setNote('');
    onPick(value);
  };
  const add = async (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation(); // the editor can sit in a form of its own
    const font = { name: name.trim().replace(/ +/g, ' '), kind };
    if (!isFontName(font.name)) return setNote('Font names have only letters, numbers and spaces.');
    setBusy(true);
    const found = await onGoogleFonts(font.name);
    setBusy(false);
    if (![...WEB_FONTS, ...own].some((f) => f.name.toLowerCase() === font.name.toLowerCase())) setPreference('email_fonts', [...own, font].slice(-MOST)).catch(showError);
    setAdding(false);
    setName('');
    pick(font);
    if (found === false) setNote(`Google Fonts has no ${font.name}. Only people who have it on their own device see it, everyone else sees ${STAND_IN[kind]}.`);
  };
  const remove = (gone: string) => { setPreference('email_fonts', own.filter((f) => f.name !== gone)).catch(showError); };

  return (
    <>
      <Select aria-label="Font" value="" onChange={(e) => choose(e.target.value)} className="w-auto min-w-28 flex-1 sm:flex-none">
        <option value="" disabled>Font</option>
        <optgroup label="Every mail app">{EVERYWHERE.map(([label, font]) => <option key={label} value={font}>{label}</option>)}</optgroup>
        <optgroup label="Web fonts">{WEB_FONTS.map((f) => <option key={f.name}>{f.name}</option>)}</optgroup>
        {own.length > 0 && <optgroup label="Your fonts">{own.map((f) => <option key={f.name}>{f.name}</option>)}</optgroup>}
        <option value="add">Your own font…</option>
      </Select>
      {adding && (
        <form onSubmit={add} className="order-last w-full space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Input autoFocus aria-label="Name of your font" placeholder="Name on Google Fonts" autoCapitalize="words" spellCheck={false} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} className="min-w-40 flex-1" />
            <Select aria-label="What it looks like" value={kind} onChange={(e) => setKind(e.target.value as FontKind)} className="w-auto">
              <option value="sans-serif">Plain letters</option>
              <option value="serif">Letters with feet</option>
              <option value="monospace">Typewriter</option>
            </Select>
            <Button type="submit" size="sm" disabled={busy || !name.trim()}>{busy ? 'Looking…' : 'Add'}</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
          </div>
          {own.length > 0 && (
            <ul className="flex flex-wrap gap-x-4">
              {own.map((f) => <li key={f.name} className="flex items-center text-sm text-foreground">{f.name}<Button type="button" size="sm" variant="ghost" aria-label={`Remove ${f.name}`} onClick={() => remove(f.name)}>Remove</Button></li>)}
            </ul>
          )}
        </form>
      )}
      {note && <p role="status" className="order-last w-full text-xs text-muted-foreground">{note}</p>}
    </>
  );
}
