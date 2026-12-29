import { api } from '@/api';
import { asHtml } from '@/lib/emailHtml';

const KEY = 'bulk-email-templates';

/**
 * Quick Send used to keep its templates in this browser only. They move to your
 * account, next to the others. Returns how many moved; one that fails stays here.
 */
export async function moveOldTemplates(): Promise<number> {
  let old: { name?: string; subject?: string; body?: string }[];
  try {
    old = JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch {
    return 0;
  }
  if (!Array.isArray(old) || old.length === 0) return 0;
  let moved = 0;
  for (const [i, t] of old.entries()) {
    try {
      await api.createTemplate({ name: t.name || 'Untitled', subject: t.subject || t.name || 'No subject', body_html: asHtml(t.body || '') });
    } catch {
      break;
    }
    moved += 1;
    localStorage.setItem(KEY, JSON.stringify(old.slice(i + 1)));
  }
  return moved;
}
