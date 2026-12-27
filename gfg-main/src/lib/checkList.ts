import { api } from '@/api';

export interface Checked { valid: number; risky: number; invalid: number; total: number }

interface What { only?: 'unchecked'; ids?: number[] }

/** Looks up the addresses of a list. The server does a portion at a time; this goes on until the end. */
export async function checkList(list: string, what: What = {}, onProgress: (done: number) => void = () => {}): Promise<Checked> {
  const all: Checked = { valid: 0, risky: 0, invalid: 0, total: 0 };
  let after = 0;
  for (;;) {
    const { summary, last } = await api.verifyContactList(list, { ...what, after });
    all.valid += summary.valid;
    all.risky += summary.risky;
    all.invalid += summary.invalid;
    all.total += summary.total;
    onProgress(all.total);
    if (!last) return all;
    after = last;
  }
}

/** "2 invalid, left out of campaigns, 5 risky", or that all is well. */
export function checkedText({ invalid, risky }: Checked): string {
  return [invalid > 0 && `${invalid.toLocaleString()} invalid, left out of campaigns`, risky > 0 && `${risky.toLocaleString()} risky`].filter(Boolean).join('. ') || 'All of them look fine.';
}
