export interface FilledPart {
  text: string;
  /** True when this part came from a placeholder. */
  filled: boolean;
}

/**
 * Fills {name} and {{name}} the way a campaign does: any letter case, and a
 * placeholder the contact has nothing for is left out. Returned in parts so
 * the page can highlight what was filled in.
 */
export function fillPlaceholders(text: string, fields: Record<string, string>): FilledPart[] {
  const parts: FilledPart[] = [];
  let from = 0;
  for (const match of text.matchAll(/\{\{([^{}]+)\}\}|\{([\w\s-]+)\}/g)) {
    const at = match.index ?? 0;
    if (at > from) parts.push({ text: text.slice(from, at), filled: false });
    const value = fields[(match[1] ?? match[2]).trim().toLowerCase()];
    if (value) parts.push({ text: value, filled: true });
    from = at + match[0].length;
  }
  if (from < text.length) parts.push({ text: text.slice(from), filled: false });
  return parts;
}
