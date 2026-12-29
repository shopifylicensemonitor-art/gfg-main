/**
 * After an update the files of the old version are gone. A tab that was open
 * meanwhile can't open a new page any more, until it loads the new version.
 */
const KEY = 'peak:reloaded-for-update';
const MISSING = /dynamically imported module|importing a module script failed|unable to preload css|valid javascript mime type/i;

/** True if a page's file couldn't be loaded, in the words of Chrome, Firefox and Safari. */
export const isMissingPage = (error: unknown) => MISSING.test(String((error as Error | null)?.message ?? error ?? ''));

/** Load the new version. Not twice within a minute, so a real problem never reloads forever. False if it didn't. */
export function reloadOnce(reload: () => void = () => window.location.reload(), now = Date.now()): boolean {
  if (navigator.onLine === false) return false;
  try {
    if (now - Number(sessionStorage.getItem(KEY) || 0) < 60_000) return false;
    sessionStorage.setItem(KEY, String(now));
  } catch {
    return false; // it can't be remembered, so better not
  }
  reload();
  return true;
}
