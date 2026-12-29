import { api } from '@/api';

// The server's link works for 15 minutes, and connecting takes a few of them.
const KEEP_MS = 8 * 60 * 1000;
let ready: { at: number; url: Promise<string> } | null = null;

/** Gets the link to Google before anyone presses Connect Gmail, so it opens at once. */
export function prepareConnectLink() {
  if (ready && Date.now() - ready.at < KEEP_MS) return;
  const next = { at: Date.now(), url: api.getAuthUrl().then((r) => r.url) };
  ready = next;
  next.url.catch(() => { if (ready === next) ready = null; }); // pressing the button asks again
}

/** The link to Google, for one try. With an address, Google skips its "Choose an account" page. */
export async function takeConnectLink(email?: string) {
  prepareConnectLink();
  const { url } = ready!;
  ready = null;
  const link = await url;
  return email ? `${link}&login_hint=${encodeURIComponent(email)}` : link;
}
